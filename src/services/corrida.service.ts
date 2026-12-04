import { corredoresDoRanking, diasEntre, type QuadroCorrida } from '../lib/corrida'
import { obterRankingVendas } from './ranking.service'

/**
 * Quadros da corrida do mês: o placar acumulado no fim de cada dia, de `inicio`
 * até `hoje`. Usa o próprio Ranking (mesmas regras e valores), um pedido por dia,
 * no máximo 4 de cada vez.
 */
export async function obterQuadrosDaCorrida(inicio: string, hoje: string): Promise<QuadroCorrida[]> {
  const dias = diasEntre(inicio, hoje)
  const quadros: QuadroCorrida[] = new Array(dias.length)
  let proximo = 0
  async function trabalhar() {
    while (proximo < dias.length) {
      const i = proximo++
      const dados = await obterRankingVendas(inicio, dias[i])
      quadros[i] = { dia: dias[i], corredores: corredoresDoRanking(dados) }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, dias.length) }, trabalhar))
  return quadros
}
