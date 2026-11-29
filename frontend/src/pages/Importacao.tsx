import { useCallback, useEffect, useRef, useState } from 'react'
import { apiAdmin, ErroApi, type CampoInvalido } from '../lib/api'
import { formatarData, formatarDataHora } from '../lib/formatos'
import './Importacao.css'

type StatusImportacao = 'PREVIA' | 'IMPORTADA' | 'FALHOU'
type Decisao = 'SUBSTITUIR' | 'IGNORAR'

type ImportacaoResumo = {
  id: string
  nomeArquivo: string
  status: StatusImportacao
  enviadaEm: string
  importadaEm: string | null
  administrador?: { id: string; nome: string }
  totalPeriodos: number
  totalIndicadoresGravados: number
}

type PeriodoPrevia = {
  coluna: string
  nome: string
  dataInicio: string | null
  dataFim: string | null
  tipoDado: 'REALIZADO' | 'ESPERADO'
  diarias: number | null
  precisaDatas: boolean
  datasSugeridas: { dataInicio: string; dataFim: string } | null
  totalIndicadores: number
  indicadoresJaImportados: number
  temIndicadoresCalculados: boolean
  existente: boolean
}

type Previa = {
  importacao: { id: string; nomeArquivo: string; status: StatusImportacao; enviadaEm: string; importadaEm: string | null }
  formato?: 'ACUMULADO' | 'MODELO_SISTEMA'
  avisos?: string[]
  periodos?: PeriodoPrevia[]
  indicadores?: { codigo: string; dimensao: string; unidade: string; linha: number; valores: Record<string, number> }[]
  arquivoJaImportado?: string | null
  erros?: { linha: number | null; coluna: string | null; mensagem: string }[]
}

type Resultado = {
  totalIndicadoresGravados: number
  periodos: { coluna: string; nome: string; acao: 'IMPORTADO' | 'SUBSTITUIDO' | 'IGNORADO'; indicadores: number }[]
  avisos: string[]
}

const ROTULO_STATUS: Record<StatusImportacao, string> = {
  PREVIA: 'Prévia',
  IMPORTADA: 'Importada',
  FALHOU: 'Falhou',
}

const ROTULO_ACAO: Record<Resultado['periodos'][number]['acao'], string> = {
  IMPORTADO: 'Importado',
  SUBSTITUIDO: 'Substituído',
  IGNORADO: 'Ignorado',
}

const LIMITE_PREVIA = 40

// Planilhas salvas pelo Excel costumam vir em Windows-1252: se o UTF-8 não servir, lê de novo.
async function lerArquivo(arquivo: File) {
  const utf8 = await arquivo.text()
  if (!utf8.includes('�')) return utf8
  const bytes = await arquivo.arrayBuffer()
  return new TextDecoder('windows-1252').decode(bytes)
}

function numero(valor: number) {
  return valor.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
}

export default function Importacao() {
  const [historico, setHistorico] = useState<ImportacaoResumo[]>([])
  const [previa, setPrevia] = useState<Previa | null>(null)
  const [datas, setDatas] = useState<Record<string, { dataInicio: string; dataFim: string }>>({})
  const [decisoes, setDecisoes] = useState<Record<string, Decisao>>({})
  const [erros, setErros] = useState<CampoInvalido[]>([])
  const [mensagem, setMensagem] = useState<{ texto: string; erro: boolean } | null>(null)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const entrada = useRef<HTMLInputElement>(null)

  const carregarHistorico = useCallback(async () => {
    try {
      setHistorico(await apiAdmin<ImportacaoResumo[]>('/api/importacoes'))
    } catch (falha) {
      setMensagem({ texto: falha instanceof Error ? falha.message : 'Não foi possível carregar as importações.', erro: true })
    }
  }, [])

  useEffect(() => {
    void carregarHistorico()
  }, [carregarHistorico])

  function abrirPrevia(dados: Previa) {
    setPrevia(dados)
    setResultado(null)
    setErros([])
    setDecisoes({})
    setDatas(
      Object.fromEntries(
        (dados.periodos ?? [])
          .filter((periodo) => periodo.precisaDatas)
          .map((periodo) => [periodo.coluna, periodo.datasSugeridas ?? { dataInicio: '', dataFim: '' }]),
      ),
    )
  }

  // UC11 passo 1: lê o CSV no navegador e envia o texto; o backend devolve a prévia (nada é gravado ainda).
  async function enviar(arquivo: File) {
    setEnviando(true)
    setMensagem(null)
    setPrevia(null)
    setResultado(null)
    setErros([])
    try {
      if (arquivo.size > 5 * 1024 * 1024) throw new ErroApi('O arquivo deve ter no máximo 5 MB.')
      const conteudo = await lerArquivo(arquivo)
      abrirPrevia(
        await apiAdmin<Previa>('/api/importacoes', {
          method: 'POST',
          body: JSON.stringify({ nomeArquivo: arquivo.name, conteudo }),
        }),
      )
    } catch (falha) {
      if (falha instanceof ErroApi && falha.codigo === 'FORMATO_INVALIDO') {
        setErros(falha.campos ?? [])
        setMensagem({ texto: 'A planilha não está no formato esperado. Nada foi importado.', erro: true })
      } else {
        setMensagem({ texto: falha instanceof Error ? falha.message : 'Não foi possível ler a planilha.', erro: true })
      }
    } finally {
      setEnviando(false)
      if (entrada.current) entrada.current.value = ''
      void carregarHistorico()
    }
  }

  async function abrir(id: string) {
    setMensagem(null)
    try {
      abrirPrevia(await apiAdmin<Previa>(`/api/importacoes/${id}`))
    } catch (falha) {
      setMensagem({ texto: falha instanceof Error ? falha.message : 'Não foi possível abrir a importação.', erro: true })
    }
  }

  // UC11 passo 4: grava os indicadores, com as datas dos períodos sem data e a decisão dos que já existem.
  async function confirmar() {
    if (!previa) return
    setConfirmando(true)
    setErros([])
    setMensagem(null)
    try {
      const datasInformadas = Object.fromEntries(
        Object.entries(datas).filter(([coluna, valor]) => decisoes[coluna] !== 'IGNORAR' && (valor.dataInicio || valor.dataFim)),
      )
      const resposta = await apiAdmin<Resultado>(`/api/importacoes/${previa.importacao.id}/confirmar`, {
        method: 'POST',
        body: JSON.stringify({ decisoes, datas: datasInformadas }),
      })
      setResultado(resposta)
      setPrevia(null)
      setMensagem({ texto: `Importação concluída: ${resposta.totalIndicadoresGravados} indicadores gravados.`, erro: false })
      void carregarHistorico()
    } catch (falha) {
      if (falha instanceof ErroApi) {
        setErros(falha.campos ?? [])
        // Períodos que só aparecem como existentes depois de informar as datas pedem decisão agora.
        if (falha.codigo === 'DECISAO_PENDENTE') {
          const colunas = (falha.campos ?? []).map((campo) => campo.campo.replace('decisoes.', ''))
          setPrevia((atual) =>
            atual
              ? { ...atual, periodos: atual.periodos?.map((periodo) => (colunas.includes(periodo.coluna) ? { ...periodo, existente: true } : periodo)) }
              : atual,
          )
        }
      }
      const textos: Record<string, string> = {
        DECISAO_PENDENTE: 'Decida o que fazer com os períodos que já existem (coluna Situação).',
        DATAS_PENDENTES: 'Confira as datas dos períodos destacados.',
      }
      const codigo = falha instanceof ErroApi ? falha.codigo : undefined
      setMensagem({
        texto: (codigo && textos[codigo]) || (falha instanceof Error ? falha.message : 'Não foi possível confirmar a importação.'),
        erro: true,
      })
    } finally {
      setConfirmando(false)
    }
  }

  const erroDe = (campo: string) => erros.find((item) => item.campo === campo)?.mensagem
  const periodos = previa?.periodos ?? []
  const podeConfirmar = previa?.importacao.status === 'PREVIA'

  return (
    <section className="importacao">
      <header className="importacao-topo">
        <div>
          <h1>Importação do Histórico</h1>
          <p>
            Traga indicadores de pesquisas anteriores (aba ACUMULADO da planilha do OTO ou o modelo do sistema, salvos como .csv).
            Nada é gravado antes da sua confirmação.
          </p>
        </div>
        <label className={`importacao-enviar${enviando ? ' desabilitado' : ''}`}>
          <input
            ref={entrada}
            type="file"
            accept=".csv,text/csv"
            disabled={enviando}
            onChange={(evento) => {
              const arquivo = evento.target.files?.[0]
              if (arquivo) void enviar(arquivo)
            }}
          />
          {enviando ? 'Lendo planilha...' : 'Enviar planilha (.csv)'}
        </label>
      </header>

      {mensagem && (
        <div className={`importacao-aviso${mensagem.erro ? ' erro' : ' sucesso'}`} role={mensagem.erro ? 'alert' : 'status'}>
          <p>{mensagem.texto}</p>
          {erros.length > 0 && !previa && (
            <ul>
              {erros.slice(0, 20).map((item, indice) => (
                <li key={`${item.campo}-${indice}`}>
                  <strong>{item.campo}:</strong> {item.mensagem}
                </li>
              ))}
              {erros.length > 20 && <li>... e mais {erros.length - 20} problema(s).</li>}
            </ul>
          )}
        </div>
      )}

      {resultado && (
        <article className="importacao-cartao">
          <header>
            <h2>Resultado da importação</h2>
          </header>
          <table>
            <thead>
              <tr>
                <th>Coluna</th>
                <th>Período</th>
                <th>Ação</th>
                <th className="num">Indicadores</th>
              </tr>
            </thead>
            <tbody>
              {resultado.periodos.map((item) => (
                <tr key={item.coluna}>
                  <td>{item.coluna}</td>
                  <td>{item.nome}</td>
                  <td>{ROTULO_ACAO[item.acao]}</td>
                  <td className="num">{item.indicadores}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {resultado.avisos.length > 0 && (
            <ul className="importacao-avisos">
              {resultado.avisos.map((aviso) => (
                <li key={aviso}>{aviso}</li>
              ))}
            </ul>
          )}
          <p className="importacao-nota">Os períodos importados já aparecem na exportação por período, na tela de Indicadores.</p>
        </article>
      )}

      {previa && previa.importacao.status === 'FALHOU' && (
        <article className="importacao-cartao">
          <header>
            <h2>{previa.importacao.nomeArquivo}</h2>
            <span className="importacao-status falhou">Falhou</span>
          </header>
          <ul className="importacao-avisos">
            {(previa.erros ?? []).map((item, indice) => (
              <li key={indice}>
                {[item.linha && `Linha ${item.linha}`, item.coluna && `coluna ${item.coluna}`].filter(Boolean).join(', ') || 'Arquivo'}:{' '}
                {item.mensagem}
              </li>
            ))}
          </ul>
        </article>
      )}

      {previa && previa.importacao.status !== 'FALHOU' && (
        <article className="importacao-cartao">
          <header>
            <div>
              <h2>
                {podeConfirmar ? 'Prévia' : 'Importação'} · {previa.importacao.nomeArquivo}
              </h2>
              <span className="importacao-sub">
                {previa.formato === 'ACUMULADO' ? 'Aba ACUMULADO da planilha do OTO' : 'Modelo do sistema'} • {periodos.length}{' '}
                {periodos.length === 1 ? 'período' : 'períodos'} • {previa.indicadores?.length ?? 0} indicadores por período
              </span>
            </div>
            <span className={`importacao-status ${previa.importacao.status.toLowerCase()}`}>{ROTULO_STATUS[previa.importacao.status]}</span>
          </header>

          {(previa.arquivoJaImportado || (previa.avisos?.length ?? 0) > 0) && (
            <ul className="importacao-avisos">
              {previa.arquivoJaImportado && <li>{previa.arquivoJaImportado}</li>}
              {previa.avisos?.map((aviso) => (
                <li key={aviso}>{aviso}</li>
              ))}
            </ul>
          )}

          <div className="importacao-rolagem">
            <table>
              <thead>
                <tr>
                  <th>Coluna</th>
                  <th>Período</th>
                  <th>Dado</th>
                  <th>Datas</th>
                  <th className="num">Indicadores</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {periodos.map((periodo) => {
                  const datasColuna = datas[periodo.coluna]
                  const erroDatas = erroDe(`datas.${periodo.coluna}`)
                  const erroDecisao = erroDe(`decisoes.${periodo.coluna}`)
                  return (
                    <tr key={periodo.coluna}>
                      <td>{periodo.coluna}</td>
                      <td>
                        {periodo.nome}
                        {periodo.diarias ? <small>{periodo.diarias} diárias na planilha</small> : null}
                      </td>
                      <td>{periodo.tipoDado === 'REALIZADO' ? 'Realizado' : 'Esperado'}</td>
                      <td>
                        {periodo.precisaDatas && podeConfirmar ? (
                          <div className="importacao-datas">
                            <input
                              type="date"
                              aria-label={`Início de ${periodo.nome}`}
                              value={datasColuna?.dataInicio ?? ''}
                              onChange={(evento) =>
                                setDatas((atual) => ({ ...atual, [periodo.coluna]: { ...atual[periodo.coluna], dataInicio: evento.target.value } }))
                              }
                            />
                            <span>a</span>
                            <input
                              type="date"
                              aria-label={`Fim de ${periodo.nome}`}
                              value={datasColuna?.dataFim ?? ''}
                              onChange={(evento) =>
                                setDatas((atual) => ({ ...atual, [periodo.coluna]: { ...atual[periodo.coluna], dataFim: evento.target.value } }))
                              }
                            />
                          </div>
                        ) : periodo.dataInicio && periodo.dataFim ? (
                          `${formatarData(periodo.dataInicio)} a ${formatarData(periodo.dataFim)}`
                        ) : (
                          '—'
                        )}
                        {periodo.precisaDatas && periodo.datasSugeridas && podeConfirmar && (
                          <small>Sugeridas por um período com o mesmo nome</small>
                        )}
                        {erroDatas && <small className="erro">{erroDatas}</small>}
                      </td>
                      <td className="num">{periodo.totalIndicadores}</td>
                      <td>
                        {periodo.existente && podeConfirmar ? (
                          <select
                            aria-label={`Decisão para ${periodo.nome}`}
                            value={decisoes[periodo.coluna] ?? ''}
                            onChange={(evento) =>
                              setDecisoes((atual) => ({ ...atual, [periodo.coluna]: evento.target.value as Decisao }))
                            }
                          >
                            <option value="">Já importado: decidir...</option>
                            <option value="SUBSTITUIR">Substituir o histórico</option>
                            <option value="IGNORAR">Ignorar esta coluna</option>
                          </select>
                        ) : periodo.existente ? (
                          'Já tinha histórico'
                        ) : (
                          'Novo'
                        )}
                        {periodo.temIndicadoresCalculados && <small>Também tem cálculo do sistema (continua valendo)</small>}
                        {erroDecisao && <small className="erro">{erroDecisao}</small>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {(previa.indicadores?.length ?? 0) > 0 && (
            <details className="importacao-indicadores">
              <summary>Ver os indicadores lidos ({previa.indicadores!.length})</summary>
              <div className="importacao-rolagem">
                <table>
                  <thead>
                    <tr>
                      <th>Indicador</th>
                      <th>Dimensão</th>
                      <th>Unidade</th>
                      {periodos.map((periodo) => (
                        <th key={periodo.coluna} className="num">
                          {periodo.nome}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previa.indicadores!.slice(0, LIMITE_PREVIA).map((item) => (
                      <tr key={`${item.codigo}:${item.dimensao}`}>
                        <td>{item.codigo}</td>
                        <td>{item.dimensao}</td>
                        <td>{item.unidade}</td>
                        {periodos.map((periodo) => (
                          <td key={periodo.coluna} className="num">
                            {item.valores[periodo.coluna] === undefined ? '—' : numero(item.valores[periodo.coluna])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {previa.indicadores!.length > LIMITE_PREVIA && (
                <p className="importacao-nota">Mostrando os primeiros {LIMITE_PREVIA}; todos serão importados.</p>
              )}
            </details>
          )}

          {podeConfirmar && (
            <footer className="importacao-acoes">
              <button type="button" className="secundario" onClick={() => setPrevia(null)} disabled={confirmando}>
                Fechar prévia
              </button>
              <button type="button" onClick={() => void confirmar()} disabled={confirmando}>
                {confirmando ? 'Importando...' : 'Confirmar importação'}
              </button>
            </footer>
          )}
        </article>
      )}

      <article className="importacao-cartao">
        <header>
          <h2>Importações anteriores</h2>
          <span className="importacao-sub">{historico.length} no total</span>
        </header>
        <div className="importacao-rolagem">
          <table>
            <thead>
              <tr>
                <th>Arquivo</th>
                <th>Enviada em</th>
                <th>Por</th>
                <th>Status</th>
                <th className="num">Períodos</th>
                <th className="num">Indicadores gravados</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {historico.length === 0 ? (
                <tr>
                  <td colSpan={7} className="importacao-vazio">
                    Nenhuma importação feita ainda.
                  </td>
                </tr>
              ) : (
                historico.map((item) => (
                  <tr key={item.id}>
                    <td>{item.nomeArquivo}</td>
                    <td>{formatarDataHora(item.enviadaEm)}</td>
                    <td>{item.administrador?.nome ?? '—'}</td>
                    <td>
                      <span className={`importacao-status ${item.status.toLowerCase()}`}>{ROTULO_STATUS[item.status]}</span>
                    </td>
                    <td className="num">{item.totalPeriodos}</td>
                    <td className="num">{item.totalIndicadoresGravados}</td>
                    <td className="num">
                      <button type="button" className="importacao-link" onClick={() => void abrir(item.id)}>
                        {item.status === 'PREVIA' ? 'Continuar' : 'Ver'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  )
}
