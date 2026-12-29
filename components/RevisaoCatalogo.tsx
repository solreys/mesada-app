'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase';
import type { ItemRegra } from '@/lib/types';
import { formatarReal } from '@/lib/calculos';

// Normaliza para comparar descrições: minúsculas, sem acento, sem pontuação.
function normal(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface Manual {
  descricao: string;
  porCrianca: Record<string, Set<number>>;
  vezes: number;
}

// Revisão do catálogo (só responsáveis): parecidos com valores diferentes, "Outro" com valor diferente
// entre os filhos, itens sem área/ícone e limpeza dos desativados.
export default function RevisaoCatalogo({ itens, onMudou }: { itens: ItemRegra[]; onMudou: () => void }) {
  const [manuais, setManuais] = useState<Manual[]>([]);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [metasAfetadas, setMetasAfetadas] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);

  const inativos = itens.filter((i) => !i.ativo);

  useEffect(() => {
    const supabase = supabaseBrowser();
    (async () => {
      const desde = new Date(Date.now() - 90 * 86_400_000).toISOString();
      const [l, p, m] = await Promise.all([
        supabase
          .from('lancamentos')
          .select('crianca_id, descricao, valor')
          .is('item_id', null)
          .eq('status', 'aprovado')
          .not('descricao', 'like', 'Estorno:%')
          .gte('criado_em', desde)
          .limit(2000),
        supabase.from('perfis').select('id, nome').eq('papel', 'crianca'),
        inativos.length
          ? supabase.from('metas').select('id', { count: 'exact', head: true }).in('item_id', inativos.map((i) => i.id))
          : Promise.resolve({ count: 0 }),
      ]);
      setNomes(Object.fromEntries((p.data ?? []).map((x) => [x.id, x.nome])));
      setMetasAfetadas(('count' in m && m.count) || 0);
      const mapa = new Map<string, Manual>();
      (l.data ?? []).forEach((x) => {
        const k = normal(x.descricao);
        const g: Manual = mapa.get(k) ?? { descricao: x.descricao, porCrianca: {}, vezes: 0 };
        const id = String(x.crianca_id);
        if (!g.porCrianca[id]) g.porCrianca[id] = new Set();
        g.porCrianca[id].add(Number(x.valor));
        g.vezes++;
        mapa.set(k, g);
      });
      setManuais(Array.from(mapa.values()).sort((a, b) => b.vezes - a.vezes));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itens.length, inativos.length]);

  // Itens ativos parecidos: mesmo tipo e um nome igual ou começando com o outro (ex.: "Não obedecer" × "Não obedecer pai").
  const ativos = itens.filter((i) => i.ativo);
  const usados = new Set<string>();
  const parecidos: ItemRegra[][] = [];
  ativos.forEach((a) => {
    if (usados.has(a.id)) return;
    const na = normal(a.descricao);
    const grupo = ativos.filter((b) => {
      if (b.categoria !== a.categoria) return false;
      const nb = normal(b.descricao);
      return b.id === a.id || na.startsWith(nb + ' ') || nb.startsWith(na + ' ') || na === nb;
    });
    if (grupo.length > 1) {
      grupo.forEach((g) => usados.add(g.id));
      parecidos.push(grupo);
    }
  });

  // "Outro" com valores diferentes entre os filhos (ou para o mesmo filho).
  const divergentes = manuais.filter((m) => {
    const valores = new Set(Object.values(m.porCrianca).flatMap((s) => Array.from(s)));
    return valores.size > 1;
  });
  const repetidosOutro = manuais.filter((m) => m.vezes >= 3);
  const semArea = itens.filter((i) => i.ativo && (!i.area || !i.icone));

  async function apagarInativos() {
    const aviso =
      `Apagar de vez ${inativos.length} item(ns) desativado(s)?\n\n` +
      'Os lançamentos antigos continuam no extrato e no histórico (com a descrição e o valor da época).' +
      (metasAfetadas ? `\n\nAtenção: ${metasAfetadas} meta(s) desses itens também serão apagadas.` : '');
    if (!window.confirm(aviso)) return;
    const { error } = await supabaseBrowser().from('itens_regras').delete().eq('ativo', false);
    setMsg(error ? 'Não foi possível apagar.' : 'Itens desativados apagados.');
    onMudou();
  }

  const tudoCerto = !parecidos.length && !divergentes.length && !repetidosOutro.length && !semArea.length && !inativos.length;

  return (
    <section className="rounded-2xl bg-slate-900 p-4 border border-slate-800 space-y-4">
      <h3 className="text-sm uppercase tracking-wide text-slate-400">Revisão do catálogo</h3>
      {tudoCerto && <p className="text-sm text-emerald-400">✓ Nada para revisar: sem repetidos, sem valores diferentes entre os filhos.</p>}

      {parecidos.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-amber-300">Itens parecidos ({parecidos.length})</p>
          {parecidos.map((g) => (
            <div key={g[0].id} className="rounded-lg bg-slate-950 px-3 py-2 text-xs space-y-0.5">
              {g.map((i) => (
                <p key={i.id} className="flex justify-between gap-2">
                  <span>{i.descricao}</span>
                  <span className={Number(i.valor) < 0 ? 'text-red-400' : 'text-emerald-400'}>{formatarReal(Number(i.valor))}</span>
                </p>
              ))}
            </div>
          ))}
          <p className="text-[11px] text-slate-500">Junte num item só (edite um e desmarque “Ativo” no outro).</p>
        </div>
      )}

      {divergentes.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-amber-300">“Outro” com valores diferentes — últimos 90 dias ({divergentes.length})</p>
          {divergentes.map((m) => (
            <div key={m.descricao} className="rounded-lg bg-slate-950 px-3 py-2 text-xs">
              <p className="font-medium">{m.descricao}</p>
              <p className="text-slate-400">
                {Object.entries(m.porCrianca)
                  .map(([id, vs]) => `${nomes[id] ?? '—'}: ${Array.from(vs).map((v) => formatarReal(v)).join(' / ')}`)
                  .join(' · ')}
              </p>
            </div>
          ))}
          <p className="text-[11px] text-slate-500">Cadastre no catálogo com um valor só: assim vale igual para os dois.</p>
        </div>
      )}

      {repetidosOutro.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-blue-300">Digitados em “Outro” 3 vezes ou mais ({repetidosOutro.length})</p>
          <ul className="text-xs text-slate-300">
            {repetidosOutro.map((m) => (
              <li key={m.descricao}>
                {m.descricao} <span className="text-slate-500">· {m.vezes}×</span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-slate-500">Vale virar botão do catálogo (“Nova linha” acima).</p>
        </div>
      )}

      {semArea.length > 0 && (
        <p className="text-xs text-slate-400">
          {semArea.length} item(ns) sem área ou ícone — ficam em “Outros” no Lançar. Escolha na lista acima.
        </p>
      )}

      {inativos.length > 0 && (
        <button onClick={apagarInativos} className="w-full rounded-lg bg-red-700 py-2 text-sm font-semibold text-white">
          🗑️ Apagar {inativos.length} item(ns) desativado(s)
        </button>
      )}
      {msg && <p className="text-xs text-emerald-400">{msg}</p>}
    </section>
  );
}
