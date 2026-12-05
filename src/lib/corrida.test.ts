import { describe, expect, it } from 'vitest'

import { classificar, diasEntre, ultimaMudanca, fraseUltrapassagem, ultrapassagens, variacaoPosicao, type Corredor } from './corrida'

const c = (id: string, valor: number, nome = id): Corredor => ({ id, nome, foto_path: null, valor })
const nomes: Record<string, string> = { a: 'Ana Souza', b: 'Bia Lima', c: 'Caio Reis', d: 'Duda Melo' }

describe('classificar', () => {
  it('maior valor na frente; empate mantém a ordem anterior, depois o nome', () => {
    expect(classificar([c('a', 10), c('b', 30), c('c', 20)])).toEqual(['b', 'c', 'a'])
    expect(classificar([c('a', 0, 'Zeca'), c('b', 0, 'Ana')])).toEqual(['b', 'a'])
    expect(classificar([c('a', 0, 'Zeca'), c('b', 0, 'Ana')], ['a', 'b'])).toEqual(['a', 'b'])
  })
})

describe('ultrapassagens', () => {
  it('acha quem passou quem', () => {
    expect(ultrapassagens(['a', 'b', 'c', 'd'], ['a', 'c', 'b', 'd'])).toEqual([{ id: 'c', passou: ['b'], para: 1 }])
    expect(ultrapassagens(['a', 'b', 'c', 'd'], ['d', 'a', 'b', 'c'])).toEqual([{ id: 'd', passou: ['a', 'b', 'c'], para: 0 }])
    expect(ultrapassagens(['a', 'b'], ['a', 'b'])).toEqual([])
    // quem entrou agora não conta como ultrapassagem
    expect(ultrapassagens(['a'], ['x', 'a'])).toEqual([])
  })

  it('variação de posição e frase do letreiro', () => {
    expect(variacaoPosicao('c', ['a', 'b', 'c'], ['c', 'a', 'b'])).toBe(2)
    expect(variacaoPosicao('a', ['a', 'b', 'c'], ['c', 'a', 'b'])).toBe(-1)
    expect(variacaoPosicao('x', ['a'], ['x', 'a'])).toBeNull()
    const nome = (id: string) => nomes[id]
    expect(fraseUltrapassagem({ id: 'd', passou: ['a', 'b', 'c'], para: 0 }, nome)).toBe('Duda assume a liderança!')
    expect(fraseUltrapassagem({ id: 'c', passou: ['b'], para: 1 }, nome)).toBe('Caio passa Bia e sobe para 2º')
    expect(fraseUltrapassagem({ id: 'd', passou: ['b', 'c'], para: 1 }, nome)).toBe('Duda passa Bia e Caio e sobe para 2º')
  })
})

describe('diasEntre', () => {
  it('lista os dias do período', () => {
    expect(diasEntre('2026-11-29', '2026-12-02')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'])
    expect(diasEntre('2026-12-01', '2026-12-01')).toEqual(['2026-12-01'])
  })
})

describe('ultimaMudanca', () => {
  const q = (dia: string, ...v: [string, number][]) => ({ dia, corredores: v.map(([id, valor]) => c(id, valor)) })
  it('acha o último dia em que alguém passou alguém', () => {
    const quadros = [
      q('01', ['a', 10], ['b', 5]),
      q('02', ['a', 10], ['b', 20]), // b passa a
      q('03', ['a', 15], ['b', 25]), // ninguém passa
    ]
    expect(ultimaMudanca(quadros)).toBe(1)
    expect(ultimaMudanca(quadros.slice(0, 1))).toBeNull()
    expect(ultimaMudanca([q('01', ['a', 10], ['b', 5]), q('02', ['a', 11], ['b', 6])])).toBeNull()
  })
})
