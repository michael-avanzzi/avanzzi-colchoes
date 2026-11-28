import { describe, expect, it } from 'vitest'

import type { RankingVendas, VendedorRanking } from '../services/ranking.service'
import {
  calcularMetaLoja,
  detectarAvisos,
  hojeBrasilia,
  montarMensagemMetaDoDia,
  montarMensagemRanking,
  periodoDoPreset,
  textoPeriodo,
  variacao,
} from './rankingVendas'

function vendedor(p: Partial<VendedorRanking>): VendedorRanking {
  return {
    posicao: 1,
    vendedor_id: '1',
    nome: 'Fulano',
    nome_syscol: 'FULANO',
    perfil_id: null,
    foto_path: null,
    valor: 0,
    pedidos: 0,
    ticket_medio: null,
    margem_pct: null,
    hoje_valor: 0,
    hoje_pedidos: 0,
    meta_diaria: null,
    meta_propria: false,
    ...p,
  }
}

function ranking(vendedores: VendedorRanking[]): RankingVendas {
  return {
    gerado_em: '2026-11-23T15:00:00Z',
    hoje: '2026-11-23',
    gestao: false,
    periodo: { inicio: '2026-11-01', fim: '2026-11-23' },
    vendedores,
    resumo: {
      valor: 0, pedidos: 0, ticket_medio: null, margem_pct: null,
      anterior_inicio: '2026-10-09', anterior_fim: '2026-10-31', anterior_valor: 0, anterior_pedidos: 0,
    },
    mes: {
      inicio: '2026-11-01', fim: '2026-11-30', dias_mes: 30, dias_passados: 23, dias_restantes: 8, valor: 0, pedidos: 0, meta: null,
      meta_dia_loja: null, meta_dia_vendedor: null, vendedores_na_meta: 0, dias_de_venda_restantes: 8, hoje_e_dia_de_venda: true,
    },
    diario: [],
    pedidos: null,
    config: null,
  }
}

describe('hojeBrasilia', () => {
  it('usa o horário de Brasília, não o do aparelho', () => {
    // 02:30 UTC do dia 24 ainda é dia 23 em Brasília (UTC-3)
    expect(hojeBrasilia(new Date('2026-11-24T02:30:00Z'))).toBe('2026-11-23')
    expect(hojeBrasilia(new Date('2026-11-24T03:30:00Z'))).toBe('2026-11-24')
  })
})

describe('periodoDoPreset', () => {
  it('monta os períodos rápidos', () => {
    expect(periodoDoPreset('hoje', '2026-11-23')).toEqual({ inicio: '2026-11-23', fim: '2026-11-23' })
    expect(periodoDoPreset('7d', '2026-11-03')).toEqual({ inicio: '2026-10-28', fim: '2026-11-03' })
    expect(periodoDoPreset('mes', '2026-11-23')).toEqual({ inicio: '2026-11-01', fim: '2026-11-23' })
    expect(periodoDoPreset('mes-passado', '2026-01-15')).toEqual({ inicio: '2025-12-01', fim: '2025-12-31' })
    expect(periodoDoPreset('ano', '2026-11-23')).toEqual({ inicio: '2026-01-01', fim: '2026-11-23' })
  })
})

describe('calcularMetaLoja', () => {
  it('calcula quanto falta, o valor por dia e o ritmo', () => {
    const m = calcularMetaLoja({ ...ranking([]).mes, valor: 449243, meta: 600000 })
    expect(m.pct).toBeCloseTo(74.87, 1)
    expect(m.falta).toBe(150757)
    expect(m.porDia).toBeCloseTo(18844.6, 0)
    expect(m.ritmoPct).toBeCloseTo(76.67, 1)
    expect(m.noRitmo).toBe(false)
  })

  it('sem meta cadastrada não inventa números', () => {
    const m = calcularMetaLoja({ ...ranking([]).mes, valor: 1000, meta: null })
    expect(m.pct).toBeNull()
    expect(m.falta).toBeNull()
    expect(m.porDia).toBeNull()
  })

  it('meta batida não pede mais por dia', () => {
    const m = calcularMetaLoja({ ...ranking([]).mes, valor: 700000, meta: 600000 })
    expect(m.falta).toBe(0)
    expect(m.porDia).toBeNull()
  })
})

describe('variacao', () => {
  it('é null sem base de comparação', () => {
    expect(variacao(100, 0)).toBeNull()
    expect(variacao(150, 100)).toBe(50)
  })
})

describe('detectarAvisos', () => {
  const ana = vendedor({ posicao: 1, vendedor_id: '2', nome: 'Ana', valor: 5000 })
  const bia = vendedor({ posicao: 2, vendedor_id: '3', nome: 'Bia', valor: 4000 })

  it('primeiro carregamento só registra o líder', () => {
    const r = detectarAvisos(ranking([ana, bia]), null, new Set())
    expect(r.avisos).toEqual([])
    expect(r.lider).toBe('2')
  })

  it('avisa quando o líder muda', () => {
    const r = detectarAvisos(ranking([ana, bia]), '3', new Set())
    expect(r.avisos.map((a) => a.tipo)).toEqual(['lider'])
    const a = r.avisos[0]
    expect(a.tipo === 'lider' && a.vendedor.nome).toBe('Ana')
  })

  it('líder com zero vendas não conta', () => {
    const zerada = vendedor({ posicao: 1, vendedor_id: '9', valor: 0 })
    expect(detectarAvisos(ranking([zerada]), '3', new Set()).avisos).toEqual([])
  })

  it('comemora a meta do dia uma vez por tela', () => {
    const bateu = vendedor({ posicao: 1, vendedor_id: '2', valor: 5000, hoje_valor: 3000, meta_diaria: 2500 })
    const primeira = detectarAvisos(ranking([bateu]), '2', new Set())
    expect(primeira.avisos.map((a) => a.chave)).toEqual(['meta:2026-11-23:2'])
    const vistas = new Set(primeira.avisos.map((a) => a.chave))
    expect(detectarAvisos(ranking([bateu]), '2', vistas).avisos).toEqual([])
  })

  it('comemora de novo aos 200% e 300%, sem repetir nível já visto', () => {
    const v = (hoje: number) => vendedor({ posicao: 1, vendedor_id: '2', valor: 9000, hoje_valor: hoje, meta_diaria: 2500 })
    const vistas = new Set<string>()
    const a1 = detectarAvisos(ranking([v(2600)]), '2', vistas).avisos
    expect(a1.map((a) => a.chave)).toEqual(['meta:2026-11-23:2'])
    a1.forEach((a) => vistas.add(a.chave))
    expect(detectarAvisos(ranking([v(4999)]), '2', vistas).avisos).toEqual([])
    const a2 = detectarAvisos(ranking([v(5000)]), '2', vistas).avisos
    expect(a2.map((a) => [a.chave, a.tipo === 'meta' && a.nivel])).toEqual([['meta:2026-11-23:2:x2', 2]])
    a2.forEach((a) => vistas.add(a.chave))
    // venda cancelada baixa para 150%: não volta a comemorar os 100%
    expect(detectarAvisos(ranking([v(3800)]), '2', vistas).avisos).toEqual([])
    // primeira vez que a tela abre já em 300%: um aviso só, de 300%
    const a3 = detectarAvisos(ranking([v(7600)]), '2', new Set()).avisos
    expect(a3.map((a) => a.chave)).toEqual(['meta:2026-11-23:2:x3'])
  })

  it('comemora a meta do dia e a do mês da loja uma vez por tela', () => {
    const dados = ranking([
      vendedor({ posicao: 1, vendedor_id: '2', valor: 5000, hoje_valor: 1500 }),
      vendedor({ posicao: 2, vendedor_id: '3', valor: 4000, hoje_valor: 1000 }),
    ])
    dados.mes = { ...dados.mes, meta: 9000, valor: 9000, meta_dia_loja: 2500 }
    const r = detectarAvisos(dados, '2', new Set())
    expect(r.avisos.map((a) => a.chave)).toEqual(['loja_mes:2026-11-01', 'loja_dia:2026-11-23'])
    expect(detectarAvisos(dados, '2', new Set(r.avisos.map((a) => a.chave))).avisos).toEqual([])
    dados.mes = { ...dados.mes, meta: 9001, meta_dia_loja: 2501 }
    expect(detectarAvisos(dados, '2', new Set()).avisos).toEqual([])
  })

  it('sem meta definida não comemora', () => {
    const semMeta = vendedor({ hoje_valor: 99999, meta_diaria: null, valor: 1 })
    expect(detectarAvisos(ranking([semMeta]), '1', new Set()).avisos).toEqual([])
  })
})

describe('textoPeriodo', () => {
  it('mostra um dia ou um intervalo', () => {
    expect(textoPeriodo('2026-11-23', '2026-11-23')).toBe('23 nov')
    expect(textoPeriodo('2026-11-01', '2026-11-23')).toBe('1 nov a 23 nov')
  })
})

describe('montarMensagemRanking', () => {
  it('lista o ranking, a meta e quem bateu a meta do dia, sem margem', () => {
    const dados = ranking([
      vendedor({ posicao: 1, vendedor_id: '3', nome: 'Dyonathan Henrique', valor: 148583.59, pedidos: 51, hoje_valor: 6200, meta_diaria: 4916, margem_pct: 44 }),
      vendedor({ posicao: 2, vendedor_id: '5', nome: 'Anderson Carneiro', valor: 108479.8, pedidos: 36, meta_diaria: 4916 }),
      vendedor({ posicao: 3, vendedor_id: '6', nome: 'Davi Valentini', valor: 74081.3, pedidos: 1 }),
      vendedor({ posicao: 4, vendedor_id: '2', nome: 'Lara Gabriele', valor: 68164.8, pedidos: 24 }),
    ])
    dados.mes = { ...dados.mes, valor: 482037, meta: 600000, meta_dia_loja: 19661, meta_dia_vendedor: 4916, vendedores_na_meta: 4 }
    const msg = montarMensagemRanking(dados)
    expect(msg).toContain('🏆 *RANKING DE VENDAS · AVANZZI*')
    expect(msg).toContain('🥇 *Dyonathan* · R$')
    expect(msg).toContain('148.584 (51 pedidos)')
    expect(msg).toContain('🥉 *Davi*')
    expect(msg).toContain('(1 pedido)')
    expect(msg).toContain('4º Lara · R$')
    expect(msg).toContain('🎯 *META DE NOVEMBRO*')
    expect(msg).toContain('(80,3% feito)')
    expect(msg).toContain('📌 *META DE HOJE*\nLoja: R$')
    expect(msg).toContain('Cada vendedor: R$')
    expect(msg).toMatch(/💰 \*VENDAS DE HOJE\*\nLoja: R\$\s6\.200\n✅ Dyonathan · R\$\s6\.200/)
    expect(msg).toContain('✅ = bateu a meta do dia')
    for (const l of msg.split('\n')) expect(l.length).toBeLessThanOrEqual(48)
    expect(msg).not.toMatch(/margem|44/i)
  })

  it('vendas de hoje incluem quem não tem meta (administrador)', () => {
    const msg = montarMensagemRanking(
      ranking([
        vendedor({ posicao: 1, vendedor_id: '3', nome: 'Dyonathan Henrique', valor: 5000, hoje_valor: 1750, meta_diaria: 4560 }),
        vendedor({ posicao: 2, vendedor_id: '7', nome: 'Michael Avanzzi', valor: 3200, hoje_valor: 3200, meta_diaria: null }),
        vendedor({ posicao: 3, vendedor_id: '6', nome: 'Davi Valentini', valor: 100, hoje_valor: 0, meta_diaria: 4560 }),
      ]),
    )
    expect(msg).toMatch(/💰 \*VENDAS DE HOJE\*\nLoja: R\$\s4\.950\n• Michael · R\$\s3\.200\n• Dyonathan · R\$\s1\.750/)
    expect(msg).not.toContain('• Davi')
    expect(msg).not.toContain('bateu a meta do dia')
  })

  it('sem vendas e sem meta', () => {
    const msg = montarMensagemRanking(ranking([vendedor({ valor: 0 })]))
    expect(msg).toContain('Nenhuma venda no período ainda.')
    expect(msg).not.toContain('META DE')
  })
})

describe('montarMensagemMetaDoDia', () => {
  it('blocos curtos: loja, depois cada vendedor com meta (quem bateu primeiro); administrador sem meta fica de fora', () => {
    const dados = ranking([
      vendedor({ posicao: 1, vendedor_id: '3', nome: 'Dyonathan Henrique', valor: 1, hoje_valor: 1750, meta_diaria: 4560 }),
      vendedor({ posicao: 2, vendedor_id: '5', nome: 'Anderson Carneiro', valor: 1, hoje_valor: 6200, meta_diaria: 4560 }),
      vendedor({ posicao: 3, vendedor_id: '6', nome: 'Davi Valentini', valor: 1, hoje_valor: 0, meta_diaria: 4560 }),
      vendedor({ posicao: 4, vendedor_id: '4', nome: 'Matheus Avanzzi', valor: 1, hoje_valor: 900, meta_diaria: null }),
    ])
    dados.mes = { ...dados.mes, meta: 600000, meta_dia_loja: 18238, meta_dia_vendedor: 4560, vendedores_na_meta: 3 }
    const msg = montarMensagemMetaDoDia(dados)
    const linhas = msg.split('\n')
    expect(linhas[0]).toBe('🎯 *META DE HOJE · AVANZZI*')
    expect(linhas[1]).toMatch(/^Segunda-feira, 23\/11 · /)
    expect(msg).toContain('🏬 *LOJA*\nVendido: R$')
    expect(msg).toContain('8.850\nMeta: R$')
    expect(msg).toMatch(/Faltam: R\$\s9\.388 \(48,5% feito\)/)
    expect(msg).toMatch(/👥 \*VENDEDORES\* · meta de R\$\s4\.560 cada/)
    expect(msg).toMatch(/✅ \*Anderson\*\nVendeu R\$\s6\.200 · meta batida! 🎉/)
    expect(msg).toMatch(/⏳ \*Dyonathan\*\nVendeu R\$\s1\.750 · faltam R\$\s2\.810/)
    expect(msg.indexOf('Anderson')).toBeLessThan(msg.indexOf('Dyonathan'))
    expect(msg).toContain('📊 1 de 3 já bateu a meta. Bora! 💪')
    // Administrador sem meta não entra na lista de metas, mas a venda dele aparece.
    expect(msg).not.toMatch(/\*Matheus\*/)
    expect(msg).toMatch(/💼 \*OUTRAS VENDAS DE HOJE\*\nMatheus · R\$\s900/)
    // nenhuma linha longa (lê bem no celular)
    for (const l of linhas) expect(l.length).toBeLessThanOrEqual(48)
  })

  it('meta própria diferente aparece na linha do vendedor', () => {
    const dados = ranking([
      vendedor({ vendedor_id: '3', nome: 'Ana', valor: 1, hoje_valor: 1000, meta_diaria: 4560 }),
      vendedor({ posicao: 2, vendedor_id: '5', nome: 'Bia', valor: 1, hoje_valor: 0, meta_diaria: 6000 }),
    ])
    const msg = montarMensagemMetaDoDia(dados)
    expect(msg).toContain('👥 *VENDEDORES*\n')
    expect(msg).toMatch(/Vendeu R\$\s0 de R\$\s6\.000 · faltam/)
  })

  it('sem meta do dia', () => {
    const msg = montarMensagemMetaDoDia(ranking([vendedor({ hoje_valor: 500 })]))
    expect(msg).toContain('Hoje não há meta do dia definida')
  })
})
