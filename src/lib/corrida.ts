import type { RankingVendas } from '../services/ranking.service'

/** Um vendedor na pista: quanto vendeu no mês até o momento do quadro. */
export type Corredor = { id: string; nome: string; foto_path: string | null; valor: number }

/** Um quadro da corrida: o placar acumulado no fim de um dia (ou agora, ao vivo). */
export type QuadroCorrida = { dia: string; corredores: Corredor[] }

export type Ultrapassagem = {
  /** Quem subiu. */
  id: string
  /** Quem ficou para trás (estava na frente e agora está atrás). */
  passou: string[]
  /** Posição nova, começando em 0. */
  para: number
}

export function corredoresDoRanking(dados: Pick<RankingVendas, 'vendedores'>): Corredor[] {
  return dados.vendedores.map((v) => ({ id: v.vendedor_id, nome: v.nome, foto_path: v.foto_path, valor: v.valor }))
}

/**
 * Ordem da corrida (ids, do 1º ao último): maior valor na frente. Empate mantém
 * a ordem anterior (ninguém troca de lugar sem vender) e depois o nome.
 */
export function classificar(corredores: Corredor[], ordemAnterior: readonly string[] = []): string[] {
  const antes = new Map(ordemAnterior.map((id, i) => [id, i]))
  return [...corredores]
    .sort(
      (a, b) =>
        b.valor - a.valor ||
        (antes.get(a.id) ?? Infinity) - (antes.get(b.id) ?? Infinity) ||
        a.nome.localeCompare(b.nome, 'pt-BR'),
    )
    .map((c) => c.id)
}

/** Quem passou quem entre duas ordens. Vendedor que entrou agora na lista não conta. */
export function ultrapassagens(antes: readonly string[], depois: readonly string[]): Ultrapassagem[] {
  const posAntes = new Map(antes.map((id, i) => [id, i]))
  const posDepois = new Map(depois.map((id, i) => [id, i]))
  const lista: Ultrapassagem[] = []
  depois.forEach((id, para) => {
    const de = posAntes.get(id)
    if (de === undefined || de <= para) return
    const passou = antes.filter((outro, i) => i < de && (posDepois.get(outro) ?? -1) > para)
    if (passou.length) lista.push({ id, passou, para })
  })
  return lista
}

/** Variação de posição: positivo = subiu. null quando não havia posição antes. */
export function variacaoPosicao(id: string, antes: readonly string[], depois: readonly string[]) {
  const de = antes.indexOf(id)
  const para = depois.indexOf(id)
  return de < 0 || para < 0 ? null : de - para
}

/** Frase do letreiro da ultrapassagem. */
export function fraseUltrapassagem(u: Ultrapassagem, nome: (id: string) => string) {
  const quem = primeiro(nome(u.id))
  if (u.para === 0) return `${quem} assume a liderança!`
  const passados = u.passou.map((id) => primeiro(nome(id)))
  const lista = passados.length > 1 ? `${passados.slice(0, -1).join(', ')} e ${passados.at(-1)}` : passados[0]
  return `${quem} passa ${lista} e sobe para ${u.para + 1}º`
}

function primeiro(nome: string) {
  return nome.trim().split(/\s+/)[0] || nome
}

/** Dias do período (AAAA-MM-DD), de `inicio` até `fim`, inclusive. */
export function diasEntre(inicio: string, fim: string) {
  const dias: string[] = []
  const d = new Date(`${inicio}T12:00:00Z`)
  const ultimo = new Date(`${fim}T12:00:00Z`)
  while (d <= ultimo) {
    dias.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return dias
}

/**
 * Índice do último quadro em que a ordem mudou em relação ao anterior (alguém
 * passou alguém), ou null se a ordem nunca mudou no período.
 */
export function ultimaMudanca(quadros: readonly QuadroCorrida[]): number | null {
  let anterior: string[] = []
  const ordens = quadros.map((q) => (anterior = classificar(q.corredores, anterior)))
  for (let i = ordens.length - 1; i > 0; i--) {
    if (ultrapassagens(ordens[i - 1], ordens[i]).length) return i
  }
  return null
}
