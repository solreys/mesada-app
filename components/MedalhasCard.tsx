'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase';
import type { ItemRegra, Meta, MetaResultado } from '@/lib/types';
import { mesCurto } from '@/lib/calculos';

interface Props {
  criancaId: string;
  nome: string;
  emJogo: number; // metas ativas valendo neste mês
}

// Coleção de medalhas: cada meta cumprida num fechamento vira uma medalha.
export default function MedalhasCard({ criancaId, nome, emJogo }: Props) {
  const [medalhas, setMedalhas] = useState<(MetaResultado & { icone: string | null })[]>([]);
  const [carregado, setCarregado] = useState(false);

  useEffect(() => {
    const supabase = supabaseBrowser();
    (async () => {
      const [r, m, i] = await Promise.all([
        supabase
          .from('metas_resultados')
          .select('*')
          .eq('crianca_id', criancaId)
          .eq('cumprida', true)
          .order('mes_referencia', { ascending: false }),
        supabase.from('metas').select('*'),
        supabase.from('itens_regras').select('id, icone'),
      ]);
      const metas = new Map<string, Meta>((m.data ?? []).map((x) => [x.id, x]));
      const icones = new Map<string, string | null>(
        ((i.data ?? []) as Pick<ItemRegra, 'id' | 'icone'>[]).map((x) => [x.id, x.icone])
      );
      setMedalhas(
        (r.data ?? []).map((x) => {
          const meta = x.meta_id ? metas.get(x.meta_id) : undefined;
          return { ...x, icone: meta?.item_id ? icones.get(meta.item_id) ?? null : null };
        })
      );
      setCarregado(true);
    })();
  }, [criancaId]);

  if (!carregado || (medalhas.length === 0 && emJogo === 0)) return null;

  return (
    <section className="rounded-2xl bg-slate-900 p-5 shadow-lg border border-slate-800 space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm uppercase tracking-wide text-slate-400">🏅 Medalhas de {nome}</h3>
        <span className="text-2xl font-bold">{medalhas.length}</span>
      </div>
      {medalhas.length === 0 ? (
        <p className="text-sm text-slate-400">
          Nenhuma ainda. Cumpra as metas do mês: cada uma vale uma medalha no fechamento.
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
      {emJogo > 0 && (
        <p className="text-xs text-slate-400">
          {emJogo} medalha(s) em jogo este mês — veja as metas acima.
        </p>
      )}
    </section>
  );
}
