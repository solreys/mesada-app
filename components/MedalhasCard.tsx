'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase';
import type { Fechamento, ItemRegra, Lancamento, Meta, MetaResultado } from '@/lib/types';
import { buscarTudo, mesCurto, valorMesada } from '@/lib/calculos';
import { bancoTemOcorrido } from '@/lib/compat';
import { calcularConquistas, type Conquista } from '@/lib/medalhas';

interface Props {
  criancaId: string;
  nome: string;
  emJogo: number; // metas ativas valendo neste mês
}

type L = Pick<Lancamento, 'item_id' | 'descricao' | 'valor' | 'criado_em' | 'ocorrido_em'>;

const rotulo = (q: string) => (/^\d{4}-\d{2}$/.test(q) ? mesCurto(q) : q);

// Coleção de medalhas: metas cumpridas no fechamento + conquistas automáticas do histórico.
export default function MedalhasCard({ criancaId, nome, emJogo }: Props) {
  const [medalhas, setMedalhas] = useState<(MetaResultado & { icone: string | null })[]>([]);
  const [conquistas, setConquistas] = useState<Conquista[]>([]);
  const [semana, setSemana] = useState({ limpos: 0, dias: 0 });
  const [aberta, setAberta] = useState<string | null>(null);
  const [carregado, setCarregado] = useState(false);

  useEffect(() => {
    const supabase = supabaseBrowser();
    (async () => {
      const campos = `item_id, descricao, valor, criado_em${(await bancoTemOcorrido(supabase)) ? ', ocorrido_em' : ''}`;
      const [r, m, i, f, l] = await Promise.all([
        supabase.from('metas_resultados').select('*').eq('crianca_id', criancaId).order('mes_referencia', { ascending: false }),
        supabase.from('metas').select('*'),
        supabase.from('itens_regras').select('*'),
        supabase.from('fechamentos_mensais').select('*').eq('crianca_id', criancaId),
        buscarTudo<L>((de, ate) =>
          supabase
            .from('lancamentos')
            .select(campos)
            .eq('crianca_id', criancaId)
            .eq('status', 'aprovado')
            .order('criado_em')
            .range(de, ate)
            .returns<L[]>()
        ),
      ]);
      const metas = new Map<string, Meta>((m.data ?? []).map((x) => [x.id, x]));
      const itens = new Map<string, ItemRegra>((i.data ?? []).map((x) => [x.id, x]));
      const resultados = (r.data ?? []) as MetaResultado[];
      setMedalhas(
        resultados
          .filter((x) => x.cumprida)
          .map((x) => {
            const meta = x.meta_id ? metas.get(x.meta_id) : undefined;
            return { ...x, icone: meta?.item_id ? itens.get(meta.item_id)?.icone ?? null : null };
          })
      );
      const calc = calcularConquistas(l, itens, (f.data ?? []) as Fechamento[], resultados, (m) => valorMesada(m));
      setConquistas(calc.conquistas);
      setSemana(calc.semanaAtual);
      setCarregado(true);
    })();
  }, [criancaId]);

  if (!carregado) return null;
  const total = medalhas.length + conquistas.reduce((a, c) => a + c.vezes, 0);
  const detalhe = conquistas.find((c) => c.id === aberta);

  return (
    <section className="rounded-2xl bg-slate-900 p-5 shadow-lg border border-slate-800 space-y-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm uppercase tracking-wide text-slate-400">🏅 Medalhas de {nome}</h3>
        <span className="text-2xl font-bold">{total}</span>
      </div>

      {semana.dias > 0 && (
        <div>
          <p className="text-xs text-slate-400 mb-1">
            Semana limpa: <strong className="text-slate-100">{semana.limpos}</strong> de {semana.dias} dia(s) sem punição até agora
            {semana.limpos === semana.dias ? ' — continue até domingo! 🗓️' : ''}
          </p>
          <div className="flex gap-1">
            {Array.from({ length: 7 }, (_, d) => (
              <span
                key={d}
                className={`h-2 flex-1 rounded ${d >= semana.dias ? 'bg-slate-800' : d < semana.limpos ? 'bg-emerald-500' : 'bg-slate-600'}`}
              />
            ))}
          </div>
        </div>
      )}

      {conquistas.length > 0 && (
        <div className="grid grid-cols-4 gap-2">
          {conquistas.map((c) => (
            <button
              key={c.id}
              onClick={() => setAberta(aberta === c.id ? null : c.id)}
              className={`relative flex flex-col items-center rounded-xl border px-1 py-2 text-center ${
                c.vezes ? 'border-amber-800 bg-amber-950/40' : 'border-slate-800 bg-slate-950 opacity-50'
              } ${aberta === c.id ? 'ring-2 ring-blue-500' : ''}`}
            >
              <span className={`text-2xl leading-none ${c.vezes ? '' : 'grayscale'}`}>{c.emoji}</span>
              <span className="mt-1 text-[10px] leading-tight text-slate-200">{c.titulo}</span>
              <span className="text-xs font-bold text-amber-300">×{c.vezes}</span>
            </button>
          ))}
        </div>
      )}
      {detalhe && (
        <p className="rounded-lg bg-slate-950 px-3 py-2 text-xs text-slate-300">
          {detalhe.emoji} {detalhe.regra}
          {detalhe.quando.length > 0 && (
            <span className="block text-slate-500">Ganhou: {detalhe.quando.slice(0, 8).map(rotulo).join(', ')}</span>
          )}
        </p>
      )}

      <div>
        <p className="text-xs text-slate-400 mb-2">Metas cumpridas</p>
        {medalhas.length === 0 ? (
          <p className="text-sm text-slate-500">
            {emJogo > 0 ? `${emJogo} medalha(s) em jogo este mês — veja as metas acima.` : 'Nenhuma meta cumprida ainda.'}
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {medalhas.map((m) => (
              <div key={m.id} className="flex flex-col items-center rounded-xl border border-amber-800 bg-amber-950/40 px-1 py-2 text-center">
                <span className="relative text-3xl leading-none">
                  🏅
                  {m.icone && <span className="absolute -bottom-1 -right-2 text-base">{m.icone}</span>}
                </span>
                <span className="mt-1 line-clamp-2 text-[10px] leading-tight text-slate-200">{m.descricao}</span>
                <span className="text-[10px] text-amber-300">{mesCurto(m.mes_referencia.slice(0, 7))}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
