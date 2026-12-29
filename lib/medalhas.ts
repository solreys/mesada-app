// Medalhas automáticas: calculadas a partir do histórico, sem nada gravado no banco.
import type { Fechamento, ItemRegra, Lancamento, MetaResultado } from '@/lib/types';
import { diaLocal, quandoAconteceu, PREFIXO_ESTORNO } from '@/lib/analise';
import { mesAtual, mesDe, somarMes } from '@/lib/calculos';

type L = Pick<Lancamento, 'item_id' | 'descricao' | 'valor' | 'criado_em' | 'ocorrido_em'>;

export interface Conquista {
  id: 'semana' | 'autocontrole' | 'azul' | 'metas';
  emoji: string;
  titulo: string;
  regra: string;
  vezes: number;
  quando: string[]; // rótulos das vezes em que ganhou (mais recente primeiro)
}

const DIA = 86_400_000;
const AREA_AUTOCONTROLE = 'Autocontrole';

// +1 por punição, −1 por estorno de punição. Dia/mês "limpo" = saldo de punições ≤ 0.
function pesoPunicao(l: L, itens: Map<string, ItemRegra>, filtroArea?: string): number {
  const item = l.item_id ? itens.get(l.item_id) : undefined;
  if (filtroArea && item?.area !== filtroArea) return 0;
  const estorno = l.descricao.startsWith(PREFIXO_ESTORNO);
  const valorOriginal = estorno ? -Number(l.valor) : Number(l.valor);
  const ehPunicao = item ? Number(item.valor) < 0 : valorOriginal < 0;
  if (!ehPunicao) return 0;
  return estorno ? -1 : 1;
}

function segundaDaSemana(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7; // segunda = 0
  x.setDate(x.getDate() - dow);
  return x;
}

export function calcularConquistas(
  lancs: L[],
  itens: Map<string, ItemRegra>,
  fechamentos: Fechamento[],
  resultados: MetaResultado[],
  valorMesada: (mes: string) => number,
  hoje = new Date()
): { conquistas: Conquista[]; semanaAtual: { limpos: number; dias: number } } {
  const conquistas: Conquista[] = [];
  if (lancs.length === 0 && resultados.length === 0) {
    return { conquistas, semanaAtual: { limpos: 0, dias: 0 } };
  }
  const primeiro = lancs.length
    ? new Date(Math.min(...lancs.map((l) => new Date(quandoAconteceu(l)).getTime())))
    : hoje;
  const inicioHoje = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());

  // Punições por dia (pela hora do acontecimento).
  const porDia = new Map<string, number>();
  lancs.forEach((l) => {
    const p = pesoPunicao(l, itens);
    if (p) porDia.set(diaLocal(quandoAconteceu(l)), (porDia.get(diaLocal(quandoAconteceu(l))) ?? 0) + p);
  });
  const diaLimpo = (t: number) => (porDia.get(diaLocal(t)) ?? 0) <= 0;

  // 🗓️ Semana limpa: semanas (seg–dom) já terminadas, começando a partir do primeiro registro.
  const semanas: string[] = [];
  let seg = segundaDaSemana(primeiro);
  if (seg.getTime() < new Date(primeiro.getFullYear(), primeiro.getMonth(), primeiro.getDate()).getTime()) {
    seg = new Date(seg.getTime() + 7 * DIA); // só semanas inteiras dentro do período registrado
  }
  for (; seg.getTime() + 7 * DIA <= inicioHoje.getTime(); seg = new Date(seg.getTime() + 7 * DIA)) {
    let limpa = true;
    for (let i = 0; i < 7; i++) if (!diaLimpo(seg.getTime() + i * DIA + 12 * 3_600_000)) limpa = false;
    if (limpa) semanas.push(`sem. ${seg.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`);
  }
  conquistas.push({
    id: 'semana',
    emoji: '🗓️',
    titulo: 'Semana limpa',
    regra: 'Uma semana inteira (seg a dom) sem punição.',
    vezes: semanas.length,
    quando: semanas.reverse(),
  });

  // Meses já terminados desde o primeiro registro.
  const meses: string[] = [];
  for (let m = mesDe(primeiro.toISOString()); m < mesAtual(); m = somarMes(m, 1)) meses.push(m);

  // 🧘 Mês de autocontrole: nenhuma punição da área Autocontrole no mês (só se a área existir no catálogo).
  const temAutocontrole = Array.from(itens.values()).some((i) => i.area === AREA_AUTOCONTROLE && Number(i.valor) < 0);
  if (temAutocontrole) {
    const ganhos = meses.filter(
      (m) =>
        lancs.filter((l) => mesDe(quandoAconteceu(l)) === m).reduce((a, l) => a + pesoPunicao(l, itens, AREA_AUTOCONTROLE), 0) <= 0
    );
    conquistas.push({
      id: 'autocontrole',
      emoji: '🧘',
      titulo: 'Mês de autocontrole',
      regra: 'Um mês inteiro sem punição de Autocontrole (gritar, perder o controle…).',
      vezes: ganhos.length,
      quando: ganhos.reverse(),
    });
  }

  // ⭐ Mês no azul: terminou o mês com o valor da mesada ou mais.
  const azul = meses.filter((m) => {
    const f = fechamentos.find((x) => x.mes_referencia.slice(0, 7) === m);
    const resultado = f
      ? Number(f.saldo_final)
      : valorMesada(m) + lancs.filter((l) => mesDe(l.criado_em) === m).reduce((a, l) => a + Number(l.valor), 0);
    return resultado >= valorMesada(m);
  });
  conquistas.push({
    id: 'azul',
    emoji: '⭐',
    titulo: 'Mês no azul',
    regra: 'Terminar o mês com a mesada inteira ou mais.',
    vezes: azul.length,
    quando: azul.reverse(),
  });

  // 🔥 Sequência de metas: a cada 3 meses seguidos com todas as metas cumpridas.
  const porMes = new Map<string, boolean>();
  resultados.forEach((r) => {
    const m = r.mes_referencia.slice(0, 7);
    porMes.set(m, (porMes.get(m) ?? true) && r.cumprida);
  });
  const mesesMetas = Array.from(porMes.keys()).sort();
  const sequencias: string[] = [];
  let seguidos = 0;
  let anterior = '';
  mesesMetas.forEach((m) => {
    seguidos = porMes.get(m) && anterior && somarMes(anterior, 1) === m ? seguidos + 1 : porMes.get(m) ? 1 : 0;
    anterior = m;
    if (seguidos > 0 && seguidos % 3 === 0) sequencias.push(`até ${m.slice(5)}/${m.slice(2, 4)}`);
  });
  conquistas.push({
    id: 'metas',
    emoji: '🔥',
    titulo: 'Sequência de metas',
    regra: '3 meses seguidos cumprindo todas as metas.',
    vezes: sequencias.length,
    quando: sequencias.reverse(),
  });

  // Semana atual: dias até hoje sem punição.
  const segAtual = segundaDaSemana(hoje);
  const dias = Math.floor((inicioHoje.getTime() - segAtual.getTime()) / DIA) + 1;
  let limpos = 0;
  for (let i = 0; i < dias; i++) if (diaLimpo(segAtual.getTime() + i * DIA + 12 * 3_600_000)) limpos++;

  return { conquistas, semanaAtual: { limpos, dias } };
}
