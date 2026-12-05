import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronUp, Crown, LogOut, Maximize, RotateCcw, Tv, X } from 'lucide-react'

import { useAuth } from '../auth/AuthProvider'
import { Logo } from '../components/layout/Logo'
import { AvisosRanking } from '../components/ranking/AvisosRanking'
import { BotaoSom } from '../components/ranking/BotaoSom'
import { Avatar } from '../components/ui/Avatar'
import { useRankingVendas } from '../hooks/useRankingVendas'
import { useSom } from '../hooks/useSom'
import {
  classificar,
  corredoresDoRanking,
  fraseUltrapassagem,
  ultimaMudanca,
  ultrapassagens,
  variacaoPosicao,
  type Corredor,
  type QuadroCorrida,
} from '../lib/corrida'
import { hojeBrasilia, nomeDoMes, periodoDoPreset } from '../lib/rankingVendas'
import { tocarUltrapassagem } from '../lib/sons'
import { mensagemDeErro } from '../lib/supabase'
import { obterQuadrosDaCorrida } from '../services/corrida.service'

/** Tempo de cada dia no replay. */
const PASSO_MS = 1700
/** Pausa no último quadro antes de entrar ao vivo. */
const PAUSA_FINAL_MS = 3500
/** Na abertura, quanto tempo a ordem de antes fica parada antes da ultrapassagem. */
const ANTES_DA_MUDANCA_MS = 1800
/** A última ultrapassagem é mostrada de novo de tempos em tempos (TV parada na tela). */
const REPETIR_A_CADA_MS = 20 * 60_000
const LETREIRO_MS = 5000

const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const diaMes = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`

type Letreiro = { chave: number; texto: string; lideranca: boolean }

/** O que está passando antes do ao vivo: o mês inteiro ou só a última ultrapassagem. */
type Sequencia = { tipo: 'replay' | 'ultima'; quadros: QuadroCorrida[] }

function useAgora(intervaloMs = 15_000) {
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => {
    const t = window.setInterval(() => setAgora(new Date()), intervaloMs)
    return () => window.clearInterval(t)
  }, [intervaloMs])
  return agora
}

/** Número que corre até o valor novo (efeito de placar). */
function useNumeroAnimado(valor: number, duracaoMs = 1000) {
  const [mostrado, setMostrado] = useState(valor)
  const atual = useRef(valor)
  useEffect(() => {
    const de = atual.current
    if (de === valor) return
    const duracao = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : duracaoMs
    const inicio = performance.now()
    let quadro = 0
    const passo = (t: number) => {
      const p = duracao > 0 ? Math.min(1, (t - inicio) / duracao) : 1
      const v = de + (valor - de) * (1 - (1 - p) ** 3)
      atual.current = v
      setMostrado(v)
      if (p < 1) quadro = requestAnimationFrame(passo)
    }
    quadro = requestAnimationFrame(passo)
    return () => cancelAnimationFrame(quadro)
  }, [valor, duracaoMs])
  return mostrado
}

function Valor({ valor }: { valor: number }) {
  return <>{moeda.format(useNumeroAnimado(valor))}</>
}

/**
 * Modo corrida: o ranking do mês como uma corrida, em tela cheia. Abre mostrando
 * a última ultrapassagem (a ordem de antes e a troca) e depois fica ao vivo; o
 * replay do mês dia a dia fica no botão ↺. Quando alguém passa alguém, a linha
 * sobe por cima das outras, brilha e aparece o letreiro da ultrapassagem.
 */
export function RankingCorridaPage() {
  const { perfil, signOut } = useAuth()
  const ehTv = perfil?.allowed && perfil.papel === 'tv'
  const agora = useAgora()
  const hoje = hojeBrasilia(agora)
  const periodo = periodoDoPreset('mes', hoje)
  const { dados, erro } = useRankingVendas(periodo.inicio, periodo.fim, 60_000)
  const som = useSom()

  const [quadros, setQuadros] = useState<QuadroCorrida[] | null>(null)
  const [sequencia, setSequencia] = useState<Sequencia | null>(null)
  const [passo, setPasso] = useState<number | null>(null)
  const [erroReplay, setErroReplay] = useState<string | null>(null)
  const [ordem, setOrdem] = useState<string[]>([])
  const [subiram, setSubiram] = useState<Set<string>>(new Set())
  const [cairam, setCairam] = useState<Set<string>>(new Set())
  const [letreiro, setLetreiro] = useState<Letreiro | null>(null)
  const ordemRef = useRef<string[]>([])
  const carregandoReplay = useRef(false)

  useEffect(() => {
    document.documentElement.classList.add('rk-tv-ativo')
    return () => document.documentElement.classList.remove('rk-tv-ativo')
  }, [])

  const iniciar = useCallback(async (tipo: Sequencia['tipo']) => {
    if (carregandoReplay.current) return
    carregandoReplay.current = true
    try {
      const q = await obterQuadrosDaCorrida(periodo.inicio, periodo.fim)
      setQuadros(q)
      setErroReplay(null)
      ordemRef.current = []
      // Última ultrapassagem: a ordem do dia anterior a ela e a ordem do dia dela.
      const i = tipo === 'ultima' ? ultimaMudanca(q) : null
      const lista = tipo === 'replay' ? q : i !== null ? [q[i - 1], q[i]] : []
      setSequencia(lista.length > 1 ? { tipo, quadros: lista } : null)
      setPasso(lista.length > 1 ? 0 : null)
    } catch (e) {
      setErroReplay(mensagemDeErro(e))
      setPasso(null)
    } finally {
      carregandoReplay.current = false
    }
  }, [periodo.inicio, periodo.fim])

  // Última ultrapassagem ao abrir e de novo a cada 20 minutos.
  useEffect(() => {
    const primeira = window.setTimeout(() => void iniciar('ultima'), 0)
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void iniciar('ultima')
    }, REPETIR_A_CADA_MS)
    return () => {
      window.clearTimeout(primeira)
      window.clearInterval(t)
    }
    // só na abertura e quando o mês vira
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodo.inicio])

  // Avança um quadro por vez; no fim, entra ao vivo.
  useEffect(() => {
    if (passo === null || !sequencia) return
    const ultimo = passo >= sequencia.quadros.length - 1
    const espera = ultimo ? PAUSA_FINAL_MS : sequencia.tipo === 'ultima' ? ANTES_DA_MUDANCA_MS : PASSO_MS
    const t = window.setTimeout(() => setPasso(ultimo ? null : passo + 1), espera)
    return () => window.clearTimeout(t)
  }, [passo, sequencia])

  const emSequencia = passo !== null && sequencia !== null
  const replay = emSequencia && sequencia.tipo === 'replay'
  const corredores: Corredor[] | null = useMemo(() => {
    if (passo !== null && sequencia) return sequencia.quadros[passo].corredores
    return dados ? corredoresDoRanking(dados) : null
  }, [passo, sequencia, dados])

  // Ordem do fechamento do dia anterior, para as setas de sobe/desce.
  const referencia = useMemo(() => {
    const q =
      passo !== null && sequencia
        ? sequencia.quadros[passo - 1]
        : quadros && quadros.length > 1
          ? quadros[quadros.length - 2]
          : undefined
    return q ? classificar(q.corredores) : null
  }, [passo, sequencia, quadros])

  // Nova ordem: anima quem passou quem.
  useEffect(() => {
    if (!corredores) return
    const anterior = ordemRef.current
    const nova = classificar(corredores, anterior)
    ordemRef.current = nova
    setOrdem(nova)
    if (!anterior.length) return
    const lista = ultrapassagens(anterior, nova)
    if (!lista.length) return

    setSubiram(new Set(lista.map((u) => u.id)))
    setCairam(new Set(lista.flatMap((u) => u.passou)))
    const limpar = window.setTimeout(() => {
      setSubiram(new Set())
      setCairam(new Set())
    }, 1800)

    // No replay do mês só a troca de líder ganha letreiro e som; nos outros casos, toda ultrapassagem.
    const destaque = [...lista].sort((a, b) => a.para - b.para).find((u) => !replay || u.para === 0)
    if (destaque) {
      const nomes = new Map(corredores.map((c) => [c.id, c.nome]))
      setLetreiro({
        chave: Date.now(),
        texto: fraseUltrapassagem(destaque, (id) => nomes.get(id) ?? ''),
        lideranca: destaque.para === 0,
      })
      tocarUltrapassagem(destaque.para === 0)
    }
    return () => window.clearTimeout(limpar)
    // passo entra só para saber se é replay no momento da troca
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [corredores])

  useEffect(() => {
    if (!letreiro) return
    const t = window.setTimeout(() => setLetreiro(null), LETREIRO_MS)
    return () => window.clearTimeout(t)
  }, [letreiro])

  function telaCheia() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void document.documentElement.requestFullscreen?.().catch(() => {})
  }

  const lista = corredores ?? []
  const lider = lista.find((c) => c.id === ordem[0])
  const maximo = Math.max(lider?.valor ?? 0, 1)
  // Ordem fixa no DOM (por id) para as linhas deslizarem em vez de serem recriadas.
  const porId = [...lista].sort((a, b) => a.id.localeCompare(b.id))
  const diaAtual = emSequencia ? sequencia.quadros[passo].dia : hoje
  const indiceDia = quadros ? quadros.findIndex((q) => q.dia === diaAtual) : -1
  // Na "última ultrapassagem" o rótulo mostra o dia em que ela aconteceu.
  const diaDaMudanca = sequencia?.tipo === 'ultima' ? sequencia.quadros[1].dia : null

  return (
    <div className="rk-tv cr-tela">
      <header className="rk-tv-topo">
        <div className="rk-tv-marca">
          <Logo />
          <div>
            <h1>Corrida de vendas</h1>
            <p>{nomeDoMes(periodo.inicio)} · pedidos do Syscol</p>
          </div>
        </div>

        <div className="cr-status" aria-live="polite">
          {replay ? (
            <span className="cr-replay">
              Replay · dia <strong>{diaMes(diaAtual)}</strong>
            </span>
          ) : emSequencia && diaDaMudanca ? (
            <span className="cr-replay">
              Última ultrapassagem · <strong>{diaDaMudanca === hoje ? 'hoje' : diaMes(diaDaMudanca)}</strong>
            </span>
          ) : (
            <span className="cr-aovivo">
              <span className="cr-ponto" aria-hidden /> Ao vivo
            </span>
          )}
        </div>

        <div className="rk-tv-hora">
          <strong>{hora.format(agora)}</strong>
          <span>{dados ? `Atualizado às ${hora.format(new Date(dados.gerado_em))}` : 'Carregando…'}</span>
        </div>
        <div className="rk-tv-botoes">
          <button
            type="button"
            className="botao-icone"
            onClick={() => void iniciar('replay')}
            aria-label="Ver o replay do mês"
            title="Ver o replay do mês"
          >
            <RotateCcw size={20} />
          </button>
          <BotaoSom som={som} />
          <button type="button" className="botao-icone" onClick={telaCheia} aria-label="Tela cheia" title="Tela cheia">
            <Maximize size={20} />
          </button>
          <Link to="/ranking/tv" className="botao-icone" aria-label="Placar (modo TV)" title="Placar (modo TV)">
            <Tv size={20} />
          </Link>
          {ehTv ? (
            <button type="button" className="botao-icone" onClick={() => void signOut()} aria-label="Sair da conta" title="Sair da conta">
              <LogOut size={20} />
            </button>
          ) : (
            <Link to="/ranking" className="botao-icone" aria-label="Sair do modo corrida" title="Sair do modo corrida">
              <X size={20} />
            </Link>
          )}
        </div>
      </header>

      {(erro || erroReplay) && <p className="alerta alerta-erro" role="alert">{erro ?? erroReplay}</p>}
      {som.ligado && som.bloqueado && (
        <p className="rk-tv-som" role="status">Toque na tela uma vez para ligar o som dos avisos</p>
      )}

      {!corredores ? (
        <p className="rk-tv-vazio">Preparando a corrida…</p>
      ) : (
        <main className="cr-pista" style={{ '--n': Math.max(lista.length, 1) } as CSSProperties}>
          {porId.map((c) => {
            const pos = ordem.indexOf(c.id)
            if (pos < 0) return null
            const pct = Math.max(0, Math.min(1, c.valor / maximo))
            const variacao = referencia ? variacaoPosicao(c.id, referencia, ordem) : null
            const classes = [
              'cr-linha',
              pos === 0 && c.valor > 0 ? 'cr-lider' : '',
              pos < 3 ? `cr-top cr-pos-${pos + 1}` : '',
              subiram.has(c.id) ? 'cr-subiu' : '',
              cairam.has(c.id) ? 'cr-caiu' : '',
            ].join(' ')
            return (
              <div key={c.id} className={classes} style={{ transform: `translateY(${pos * 100}%)` }}>
                <div className="cr-cartao">
                  <span className="cr-pos">{pos + 1}º</span>
                  <Avatar nome={c.nome} fotoPath={c.foto_path} tamanho={64} className="cr-foto" />
                  <div className="cr-info">
                    <div className="cr-nome">
                      {pos === 0 && c.valor > 0 && <Crown className="cr-coroa" aria-label="Líder" />}
                      <span>{c.nome}</span>
                      {variacao !== null && variacao !== 0 && (
                        <span className={`cr-var ${variacao > 0 ? 'cr-var-sobe' : 'cr-var-desce'}`}>
                          {variacao > 0 ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
                          {Math.abs(variacao)}
                          <span className="sr-only">{variacao > 0 ? ' posições acima' : ' posições abaixo'} de ontem</span>
                        </span>
                      )}
                    </div>
                    <div className="cr-trilho">
                      <div className="cr-barra" style={{ '--p': pct } as CSSProperties} />
                      <span className="cr-valor">
                        <Valor valor={c.valor} />
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </main>
      )}

      {quadros && quadros.length > 1 && (
        <footer className="cr-rodadas" aria-hidden>
          {quadros.map((q, i) => (
            <span
              key={q.dia}
              className={`cr-rodada ${i <= indiceDia || indiceDia < 0 ? 'cr-rodada-feita' : ''} ${
                i === (indiceDia < 0 ? quadros.length - 1 : indiceDia) ? 'cr-rodada-atual' : ''
              }`}
            >
              {q.dia.slice(8, 10)}
            </span>
          ))}
        </footer>
      )}

      {letreiro && (
        <div key={letreiro.chave} className={`cr-letreiro ${letreiro.lideranca ? 'cr-letreiro-lider' : ''}`} role="status">
          <span className="cr-letreiro-tag">{letreiro.lideranca ? 'Novo líder' : 'Ultrapassagem'}</span>
          <span className="cr-letreiro-texto">{letreiro.texto}</span>
        </div>
      )}

      {!emSequencia && <AvisosRanking dados={dados} />}
    </div>
  )
}
