import type { RankingVendas, VendedorRanking } from '../services/ranking.service'

/** Data de hoje em Brasília, no formato AAAA-MM-DD (independe do fuso do aparelho). */
export function hojeBrasilia(agora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(agora)
}

const iso = (d: Date) => d.toISOString().slice(0, 10)

export type PresetPeriodo = 'hoje' | '7d' | 'mes' | 'mes-passado' | 'ano'

export const PRESETS: [PresetPeriodo, string][] = [
  ['hoje', 'Hoje'],
  ['7d', '7 dias'],
  ['mes', 'Este mês'],
  ['mes-passado', 'Mês passado'],
  ['ano', 'Este ano'],
]

/** Início e fim (inclusive) de um período rápido, a partir de "hoje" em AAAA-MM-DD. */
export function periodoDoPreset(preset: PresetPeriodo, hoje: string): { inicio: string; fim: string } {
  const [a, m, d] = hoje.split('-').map(Number)
  if (preset === 'hoje') return { inicio: hoje, fim: hoje }
  if (preset === '7d') return { inicio: iso(new Date(Date.UTC(a, m - 1, d - 6))), fim: hoje }
  if (preset === 'mes-passado') {
    return { inicio: iso(new Date(Date.UTC(a, m - 2, 1))), fim: iso(new Date(Date.UTC(a, m - 1, 0))) }
  }
  if (preset === 'ano') return { inicio: `${a}-01-01`, fim: hoje }
  return { inicio: iso(new Date(Date.UTC(a, m - 1, 1))), fim: hoje }
}

export type MetaLoja = {
  meta: number | null
  vendido: number
  pct: number | null
  falta: number | null
  porDia: number | null
  diasRestantes: number
  /** Onde a loja deveria estar hoje, em % da meta, vendendo o mesmo valor todo dia. */
  ritmoPct: number
  noRitmo: boolean
}

export function calcularMetaLoja(mes: RankingVendas['mes']): MetaLoja {
  const meta = mes.meta && mes.meta > 0 ? mes.meta : null
  const pct = meta ? (100 * mes.valor) / meta : null
  const falta = meta ? Math.max(0, meta - mes.valor) : null
  const porDia = meta && falta && mes.dias_restantes > 0 ? falta / mes.dias_restantes : null
  const ritmoPct = mes.dias_mes > 0 ? (100 * mes.dias_passados) / mes.dias_mes : 0
  return {
    meta,
    vendido: mes.valor,
    pct,
    falta,
    porDia,
    diasRestantes: mes.dias_restantes,
    ritmoPct,
    noRitmo: pct !== null && pct >= ritmoPct,
  }
}

/** Variação percentual; null quando não há base de comparação. */
export function variacao(atual: number, anterior: number) {
  return anterior > 0 ? (100 * (atual - anterior)) / anterior : null
}

export function primeiroNome(nome: string) {
  return nome.trim().split(/\s+/)[0] || nome
}

export function bateuMetaDoDia(v: Pick<VendedorRanking, 'hoje_valor' | 'meta_diaria'>) {
  return v.meta_diaria !== null && v.meta_diaria > 0 && v.hoje_valor >= v.meta_diaria
}

export type AvisoRanking =
  | { tipo: 'lider'; vendedor: VendedorRanking; chave: string }
  | { tipo: 'meta'; vendedor: VendedorRanking; chave: string; /** 1 = 100% da meta, 2 = 200%... */ nivel: number }
  | { tipo: 'loja_dia'; valor: number; meta: number; chave: string }
  | { tipo: 'loja_mes'; valor: number; meta: number; chave: string }

/** Quantas vezes a meta do dia foi batida: 1 = 100%, 2 = 200%... */
export function nivelDaMeta(valor: number, meta: number) {
  return meta > 0 ? Math.floor(valor / meta) : 0
}

function chaveMeta(hoje: string, vendedorId: string, nivel: number) {
  return nivel <= 1 ? `meta:${hoje}:${vendedorId}` : `meta:${hoje}:${vendedorId}:x${nivel}`
}

/** Vendido hoje pela loja (soma das vendas de hoje de cada vendedor). */
export function vendidoHojeLoja(dados: Pick<RankingVendas, 'vendedores'>) {
  return dados.vendedores.reduce((s, v) => s + v.hoje_valor, 0)
}

/**
 * Avisos para mostrar na tela, comparando com o que esta tela já viu:
 * - "lider": o 1º lugar do período mudou desde a última atualização;
 * - "meta": um vendedor bateu a meta do dia (100%, de novo aos 200%, 300%...) e esta tela ainda não comemorou;
 * - "loja_dia" / "loja_mes": a loja bateu a meta do dia / do mês (uma vez por tela).
 * O primeiro carregamento de um período só registra o líder, sem aviso.
 */
export function detectarAvisos(
  dados: RankingVendas,
  liderAnterior: string | null | undefined,
  metasJaVistas: ReadonlySet<string>,
): { avisos: AvisoRanking[]; lider: string | null } {
  const avisos: AvisoRanking[] = []
  const lider = dados.vendedores.find((v) => v.posicao === 1 && v.valor > 0) ?? null
  if (lider && liderAnterior && liderAnterior !== lider.vendedor_id) {
    avisos.push({ tipo: 'lider', vendedor: lider, chave: `lider:${dados.periodo.inicio}:${lider.vendedor_id}` })
  }
  for (const v of dados.vendedores) {
    if (!bateuMetaDoDia(v)) continue
    const nivel = nivelDaMeta(v.hoje_valor, v.meta_diaria as number)
    // Já comemorou este nível ou um maior (venda cancelada pode baixar o nível): não repete.
    const visto = Array.from({ length: 20 }, (_, i) => chaveMeta(dados.hoje, v.vendedor_id, nivel + i)).some((c) => metasJaVistas.has(c))
    if (!visto) avisos.push({ tipo: 'meta', vendedor: v, chave: chaveMeta(dados.hoje, v.vendedor_id, nivel), nivel })
  }
  // Metas da loja primeiro (a do mês antes da do dia): são as notícias maiores.
  const loja: AvisoRanking[] = []
  const metaDia = dados.mes.meta_dia_loja
  const hoje = vendidoHojeLoja(dados)
  const chaveDia = `loja_dia:${dados.hoje}`
  if (metaDia && metaDia > 0 && hoje >= metaDia && !metasJaVistas.has(chaveDia)) {
    loja.push({ tipo: 'loja_dia', valor: hoje, meta: metaDia, chave: chaveDia })
  }
  const metaMes = dados.mes.meta
  const chaveMes = `loja_mes:${dados.mes.inicio}`
  if (metaMes && metaMes > 0 && dados.mes.valor >= metaMes && !metasJaVistas.has(chaveMes)) {
    loja.unshift({ tipo: 'loja_mes', valor: dados.mes.valor, meta: metaMes, chave: chaveMes })
  }
  avisos.unshift(...loja)
  return { avisos, lider: lider?.vendedor_id ?? null }
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const MESES_LONGOS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
]

/** '2026-11-23' -> '23 nov' */
export function dataCurta(d: string) {
  const [, m, dia] = d.split('-').map(Number)
  return `${dia} ${MESES[m - 1]}`
}

/** '2026-11-23' -> 'novembro' */
export function nomeDoMes(d: string) {
  return MESES_LONGOS[Number(d.slice(5, 7)) - 1] ?? ''
}

export function textoPeriodo(inicio: string, fim: string) {
  if (inicio === fim) return dataCurta(inicio)
  return `${dataCurta(inicio)} a ${dataCurta(fim)}`
}

const moedaMsg = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const pctMsg = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const horaMsg = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
const MEDALHAS = ['🥇', '🥈', '🥉']

/**
 * Mensagem do ranking atual para o grupo de vendas no WhatsApp
 * (*negrito* e _itálico_ no formato do WhatsApp). Não inclui margem nem custo.
 */
export function montarMensagemRanking(dados: RankingVendas) {
  const { periodo, vendedores, mes } = dados
  const linhas: string[] = [
    '🏆 *RANKING DE VENDAS · AVANZZI*',
    `${textoPeriodo(periodo.inicio, periodo.fim)} · atualizado às ${horaMsg.format(new Date(dados.gerado_em))}`,
    '',
  ]

  const comVenda = vendedores.filter((v) => v.valor > 0)
  if (comVenda.length === 0) {
    linhas.push('Nenhuma venda no período ainda.')
  } else {
    for (const v of vendedores) {
      const posicao = MEDALHAS[v.posicao - 1] ?? `${v.posicao}º`
      const pedidos = v.pedidos === 1 ? '1 pedido' : `${v.pedidos} pedidos`
      const texto = `${posicao} ${v.posicao <= 3 ? `*${primeiroNome(v.nome)}*` : primeiroNome(v.nome)} · ${moedaMsg.format(v.valor)} (${pedidos})`
      linhas.push(texto)
    }
  }

  if (mes.meta && mes.meta > 0) {
    const pct = (100 * mes.valor) / mes.meta
    const falta = Math.max(0, mes.meta - mes.valor)
    linhas.push(
      '',
      `🎯 *META DE ${nomeDoMes(mes.inicio).toUpperCase()}*`,
      `Vendido: ${moedaMsg.format(mes.valor)}`,
      `Meta: ${moedaMsg.format(mes.meta)} (${pctMsg.format(pct)}% feito)`,
    )
    if (falta === 0) {
      linhas.push('✅ Meta do mês batida!')
    } else {
      linhas.push(`Faltam: ${moedaMsg.format(falta)}`)
      if (mes.meta_dia_loja && mes.meta_dia_loja > 0) {
        linhas.push('', '📌 *META DE HOJE*', `Loja: ${moedaMsg.format(mes.meta_dia_loja)}`)
        if (mes.meta_dia_vendedor) linhas.push(`Cada vendedor: ${moedaMsg.format(mes.meta_dia_vendedor)}`)
      }
    }
  }

  // Vendas de hoje: todo mundo que vendeu hoje (administradores também), ✅ em quem bateu a meta.
  const venderamHoje = vendedores.filter((v) => v.hoje_valor > 0).sort((a, b) => b.hoje_valor - a.hoje_valor)
  if (venderamHoje.length > 0) {
    const totalHoje = venderamHoje.reduce((s, v) => s + v.hoje_valor, 0)
    linhas.push('', '💰 *VENDAS DE HOJE*', `Loja: ${moedaMsg.format(totalHoje)}`)
    for (const v of venderamHoje) {
      linhas.push(`${bateuMetaDoDia(v) ? '✅' : '•'} ${primeiroNome(v.nome)} · ${moedaMsg.format(v.hoje_valor)}`)
    }
    if (venderamHoje.some((v) => bateuMetaDoDia(v))) linhas.push('✅ = bateu a meta do dia')
  }

  linhas.push('', '_Enviado pelo Avanzzi Mobile_')
  return linhas.join('\n')
}

const diaMsg = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', timeZone: 'UTC' })

/**
 * Mensagem só da meta de hoje para o grupo de vendas, em blocos curtos (cada
 * informação numa linha, para ler bem no celular): a loja contra a meta do dia
 * e cada vendedor com meta contra a dele, quem bateu primeiro.
 * Usa as vendas de hoje, qualquer que seja o período escolhido na tela.
 */
export function montarMensagemMetaDoDia(dados: RankingVendas) {
  const { mes, vendedores } = dados
  const dia = diaMsg.format(new Date(`${dados.hoje}T12:00:00Z`))
  const linhas: string[] = [
    '🎯 *META DE HOJE · AVANZZI*',
    `${dia.charAt(0).toUpperCase()}${dia.slice(1)} · ${horaMsg.format(new Date(dados.gerado_em))}`,
  ]

  // Loja
  const vendidoHoje = vendedores.reduce((s, v) => s + v.hoje_valor, 0)
  linhas.push('', '🏬 *LOJA*', `Vendido: ${moedaMsg.format(vendidoHoje)}`)
  if (mes.meta_dia_loja && mes.meta_dia_loja > 0) {
    const pct = (100 * vendidoHoje) / mes.meta_dia_loja
    linhas.push(`Meta: ${moedaMsg.format(mes.meta_dia_loja)}`)
    if (vendidoHoje >= mes.meta_dia_loja) linhas.push(`✅ Meta da loja batida! (${pctMsg.format(pct)}%)`)
    else linhas.push(`Faltam: ${moedaMsg.format(mes.meta_dia_loja - vendidoHoje)} (${pctMsg.format(pct)}% feito)`)
  }

  // Vendedores (só quem tem meta: administradores e gerentes ficam de fora)
  const comMeta = vendedores
    .filter((v) => v.meta_diaria !== null && v.meta_diaria > 0)
    .map((v) => ({ v, meta: v.meta_diaria as number, pct: (100 * v.hoje_valor) / (v.meta_diaria as number) }))
    .sort((a, b) => b.pct - a.pct || b.v.hoje_valor - a.v.hoje_valor)

  if (comMeta.length === 0) {
    linhas.push('', 'Hoje não há meta do dia definida para os vendedores.')
  } else {
    const metaUnica = comMeta.every((x) => x.meta === comMeta[0].meta) ? comMeta[0].meta : null
    linhas.push('', metaUnica ? `👥 *VENDEDORES* · meta de ${moedaMsg.format(metaUnica)} cada` : '👥 *VENDEDORES*')
    for (const { v, meta } of comMeta) {
      const bateu = v.hoje_valor >= meta
      const deMeta = metaUnica ? '' : ` de ${moedaMsg.format(meta)}`
      linhas.push('', `${bateu ? '✅' : '⏳'} *${primeiroNome(v.nome)}*`)
      linhas.push(
        bateu
          ? `Vendeu ${moedaMsg.format(v.hoje_valor)}${deMeta} · meta batida! 🎉`
          : `Vendeu ${moedaMsg.format(v.hoje_valor)}${deMeta} · faltam ${moedaMsg.format(meta - v.hoje_valor)}`,
      )
    }
    const bateram = comMeta.filter((x) => x.v.hoje_valor >= x.meta).length
    linhas.push(
      '',
      bateram === comMeta.length
        ? '🔥 Todo mundo bateu a meta de hoje!'
        : `📊 ${bateram} de ${comMeta.length} já ${bateram === 1 ? 'bateu' : 'bateram'} a meta. Bora! 💪`,
    )
  }

  // Quem vendeu hoje sem ter meta (administradores e gerentes): aparece, sem meta.
  const semMeta = vendedores
    .filter((v) => !(v.meta_diaria !== null && v.meta_diaria > 0) && v.hoje_valor > 0)
    .sort((a, b) => b.hoje_valor - a.hoje_valor)
  if (semMeta.length > 0) {
    linhas.push('', '💼 *OUTRAS VENDAS DE HOJE*')
    for (const v of semMeta) linhas.push(`${primeiroNome(v.nome)} · ${moedaMsg.format(v.hoje_valor)}`)
  }

  linhas.push('', '_Enviado pelo Avanzzi Mobile_')
  return linhas.join('\n')
}
