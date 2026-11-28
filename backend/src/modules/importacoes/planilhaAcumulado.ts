// Leitura da aba ACUMULADO da planilha do OTO salva como CSV (UC11 / RF07), sem banco.
//
// Como a aba é organizada:
//   - uma linha com os períodos nas colunas: "TAXA OCUPAÇÃO – CONSOLIDADA SETEMBRO 2026",
//     "TAXA OCUPAÇÃO – CONSOLIDADA NATAL 2025"... (CONSOLIDADA = realizado; EXPECTATIVA = esperado);
//   - os rótulos em português na coluna à esquerda do primeiro período (coluna B na planilha);
//   - percentuais guardados como fração (0,4849) e mostrados como 48,49%;
//   - um bloco com o nome, os leitos e a taxa de cada meio de hospedagem, que não é importado (LGPD);
//   - os blocos de diária média, RevPAR, UH e receita, primeiro ARITMÉTICA e depois PONDERADA.
//
// A planilha não tem datas. Períodos com nome de mês ("SETEMBRO 2026") recebem o primeiro e o último
// dia do mês; os demais (feriados e eventos) recebem as datas do administrador na confirmação.

import { lerCsv, letraDaColuna, type ErroPlanilha, type IndicadorPlanilha, type PeriodoPlanilha } from './planilhaHistorica'

const MAXIMO_DE_ERROS = 50

type Indicador = { codigo: string; unidade: string; dimensao?: string }

// Rótulo normalizado: sem acentos, em maiúsculas e só com letras, números e espaços.
export function normalizarRotulo(texto: string) {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
}

// Linhas de indicador da aba ACUMULADO. Rótulos repetidos na planilha (ex.: o total de turistas
// aparece no boletim e de novo no detalhamento) apontam para o mesmo código.
const ROTULOS: Record<string, Indicador> = Object.fromEntries(
  (
    [
      ['TAXA DE OCUPAÇÃO HOTELEIRA', 'TAXA_OCUPACAO_PONDERADA', '%'],
      ['QUANTIDADE ESTIMADA DE TURISTAS HOSPEDADOS EM MEIOS DE HOSPEDAGEM REGULAR', 'TURISTAS_MEIOS_REGULARES', 'turistas'],
      ['QTDE. ESTIMADA DE TURISTAS HOSPEDADOS EM RHC (REGISTRO DE HOSPEDAGEM CASEIRA)', 'TURISTAS_RHC', 'turistas'],
      ['QUANTIDADE ESTIMADA DE TURISTAS “DAY USE” (QUE NÃO PERNOITAM NA CIDADE)', 'TURISTAS_DAY_USE', 'turistas'],
      ['QUANTIDADE TOTAL ESTIMADA DE TURISTAS NO PERÍODO', 'TURISTAS_TOTAL', 'turistas'],
      ['QUANTIDADE ESTIMADA DE TURISTAS POR DIA DURANTE O PERÍODO', 'TURISTAS_POR_DIA', 'turistas/dia'],
      ['% DOS MEIOS HOSPEDAGEM RESPONDENTES', 'COBERTURA_ESTABELECIMENTOS', '%'],
      ['% DOS LEITOS RESPONDENTES – GERAL', 'COBERTURA_LEITOS_REAIS', '%'],
      ['% LEITOS DOS RESPONDENTES – MÉDIA', 'COBERTURA_LEITOS', '%'],
      ['QUANTIDADE DE DIÁRIAS DO PERÍODO PESQUISADO', 'DIARIAS_DO_PERIODO', 'diárias'],
      ['QTDE TOTAL DE MH', 'INVENTARIO_ESTABELECIMENTOS', 'estabelecimentos'],
      ['QTDE TOTAL DE UHs DOS MH', 'INVENTARIO_UH', 'UH'],
      ['QTDE TOTAL DE LEITOS DOS MH', 'INVENTARIO_LEITOS_REAIS', 'leitos'],
      ['QTDE TOTAL DE RHC', 'INVENTARIO_RHC', 'UH'],
      ['QTD. LEITOS RHC', 'INVENTARIO_RHC_LEITOS_REAIS', 'leitos'],
      ['QTDE. TOTAL DOS LEITOS MH + RHC', 'INVENTARIO_LEITOS_REAIS_COM_RHC', 'leitos'],
      ['QTDE. TOTAL LEITOS MH – MÉDIA', 'INVENTARIO_LEITOS_MEDIOS', 'leitos'],
      ['QTDE. TOTAL LEITOS RHC – MÉDIA', 'INVENTARIO_RHC_LEITOS_MEDIOS', 'leitos'],
      ['QTDE. TOTAL LEITOS MH + RHC – MÉDIA', 'INVENTARIO_LEITOS_MEDIOS_COM_RHC', 'leitos'],
      ['QTDE. TOTAL DOS MH RESPONDENTES', 'ESTABELECIMENTOS_RESPONDENTES', 'estabelecimentos'],
      ['QTDE. TOTAL DAS Uhs RESPONDENTES', 'UH_RESPONDENTES', 'UH'],
      ['QTDE. TOTAL DOS LEITOS RESPONDENTES', 'LEITOS_REAIS_RESPONDENTES', 'leitos'],
      ['QTDE. TOTAL DOS LEITOS NÃO RESPONDENTES', 'LEITOS_REAIS_NAO_RESPONDENTES', 'leitos'],
      ['QTDE. TOTAL LEITOS RESPONDENTES – MÉDIA', 'LEITOS_RESPONDENTES', 'leitos'],
      ['QTDE. TOTAL LEITOS NÃO RESPONDENTES – MÉDIA', 'LEITOS_NAO_RESPONDENTES', 'leitos'],
      ['QTD. TURISTAS DOS MH RESPONDENTES', 'TURISTAS_RESPONDENTES', 'turistas'],
      ['QTD. TURISTAS DOS MH NÃO RESPONDENTES', 'TURISTAS_NAO_RESPONDENTES', 'turistas'],
      ['QTDE. TOTAL TURISTAS DOS MH REGULARES', 'TURISTAS_MEIOS_REGULARES', 'turistas'],
      ['QTDE. TOTAL TURISTAS DOS MH REGULARES POR DIA', 'TURISTAS_MEIOS_REGULARES_POR_DIA', 'turistas/dia'],
      ['QTDE. TOTAL TURISTAS DOS RHC', 'TURISTAS_RHC', 'turistas'],
      ['QTDE. TOTAL TURISTAS DOS RHC POR DIA', 'TURISTAS_RHC_POR_DIA', 'turistas/dia'],
      ['QTDE TOTAL TURISTA DAY USE', 'TURISTAS_DAY_USE', 'turistas'],
      ['QTDE TOTAL TURISTA DAY USE POR DIA', 'TURISTAS_DAY_USE_POR_DIA', 'turistas/dia'],
      ['QTDE. TOTAL DE TURISTAS HOSPEDADOS EM MH + RHC', 'TURISTAS_HOSPEDADOS', 'turistas'],
      ['QTDE. TOTAL DE TURISTAS HOSPEDADOS + DAY USE (MH + RHC + DAY USE)', 'TURISTAS_TOTAL', 'turistas'],
      ['QTDE. TOTAL DE TURISTAS HOSPEDADOS EM MH + RHC POR DIA', 'TURISTAS_HOSPEDADOS_POR_DIA', 'turistas/dia'],
      ['QTDE. TOTAL DE TURISTAS HOSPEDADOS + DAY USE POR DIA (MH + RHC + DAY USE)', 'TURISTAS_POR_DIA', 'turistas/dia'],
    ] as const
  ).map(([rotulo, codigo, unidade]) => [normalizarRotulo(rotulo), { codigo, unidade }]),
)

// Início do bloco por meio de hospedagem (nome, leitos e taxa de cada um): ignorado até a próxima seção.
const INICIO_BLOCO_POR_ESTABELECIMENTO = normalizarRotulo('MEIO DE HOSPEDAGEM')
const SECAO_FAIXAS = normalizarRotulo('% FAIXA DE OCUPAÇÃO DOS MH RESPONDENTES')
const FAIXAS: Record<string, string> = { EXCELENTE: 'EXCELENTE', OTIMA: 'OTIMA', BOA: 'BOA', REGULAR: 'REGULAR', RUIM: 'RUIM' }
const TIPOS_DIARIA: Record<string, string> = { HOTEL: 'HOTEL', RESORT: 'RESORT', POUSADA: 'POUSADA', GERAL: 'GERAL' }

// Subtabelas do bloco de diária média, pelo texto da coluna de valores na linha "TIPO".
function subtabelaDiaria(cabecalho: string, metodo: string): Indicador | null {
  const texto = normalizarRotulo(cabecalho)
  if (texto.startsWith('DIARIA MEDIA')) return { codigo: `DIARIA_MEDIA_${metodo}`, unidade: 'R$' }
  if (texto.startsWith('REVPAR')) return { codigo: `REVPAR_${metodo}`, unidade: 'R$' }
  if (texto.startsWith('QTDE TOTAL DE UH')) return { codigo: 'UH_POR_TIPO', unidade: 'UH' }
  if (texto.startsWith('RECEITA ESTIMADA')) return { codigo: `RECEITA_ESTIMADA_${metodo}`, unidade: 'R$' }
  return null
}

const CABECALHO_PERIODO = /^TAXA\s+(?:DE\s+)?OCUPA[ÇC][ÃA]O\s*[–—-]\s*(CONSOLIDADA|EXPECTATIVA|ESPERADA)\s+(.+)$/i

const MESES = ['JANEIRO', 'FEVEREIRO', 'MARCO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO']

// "SETEMBRO 2026", "Setembro/2026" ou "MARÇO DE 2026" viram o mês inteiro.
export function datasDoMes(nome: string): { dataInicio: string; dataFim: string } | null {
  const partes = /^([A-Z]+)(?: DE)? (\d{4})$/.exec(normalizarRotulo(nome))
  const mes = partes ? MESES.indexOf(partes[1]) : -1
  if (!partes || mes === -1) return null
  const ano = Number(partes[2])
  const ultimoDia = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate()
  const mm = String(mes + 1).padStart(2, '0')
  return { dataInicio: `${ano}-${mm}-01`, dataFim: `${ano}-${mm}-${String(ultimoDia).padStart(2, '0')}` }
}

// O Excel salva o CSV como o número aparece na tela, no idioma do computador: "48,49%" e
// "R$ 1.234,56" em português, "48.49%" e "R$ 1,234.56" em inglês. O separador decimal é o que
// aparece com 1 ou 2 casas no fim de um número, ou o último quando há ponto e vírgula juntos.
export function detectarDecimal(textos: string[], padrao: ',' | '.'): ',' | '.' {
  let virgula = 0
  let ponto = 0
  for (const bruto of textos) {
    const texto = bruto.replace(/[%\s]|R\$/gi, '')
    if (!/^-?[\d.,]+$/.test(texto)) continue
    const ultimaVirgula = texto.lastIndexOf(',')
    const ultimoPonto = texto.lastIndexOf('.')
    if (ultimaVirgula !== -1 && ultimoPonto !== -1) {
      if (ultimaVirgula > ultimoPonto) virgula++
      else ponto++
    } else if (/,\d{1,2}$/.test(texto)) {
      virgula++
    } else if (/\.\d{1,2}$/.test(texto)) {
      ponto++
    }
  }
  if (virgula === ponto) return padrao
  return virgula > ponto ? ',' : '.'
}

export function lerValor(bruto: string, decimal: ',' | '.'): { valor: number; percentual: boolean } | null {
  const percentual = bruto.includes('%')
  let texto = bruto.replace(/[%\s]|R\$/gi, '')
  if (!/^-?[\d.,]+$/.test(texto)) return null
  texto = decimal === ',' ? texto.replace(/\./g, '').replace(',', '.') : texto.replace(/,/g, '')
  if (!/^-?\d+(\.\d+)?$/.test(texto)) return null
  const valor = Number(texto)
  return Number.isFinite(valor) ? { valor, percentual } : null
}

export type PlanilhaAcumuladoLida =
  | { ok: true; periodos: PeriodoPlanilha[]; indicadores: IndicadorPlanilha[]; avisos: string[] }
  | { ok: false; erros: ErroPlanilha[] }

export function pareceAbaAcumulado(conteudo: string) {
  const inicio = conteudo.slice(0, 20000)
  return /TAXA\s+(?:DE\s+)?OCUPA[ÇC][ÃA]O\s*[–—-]\s*(CONSOLIDADA|EXPECTATIVA|ESPERADA)/i.test(inicio)
}

export function lerAbaAcumulado(conteudo: string): PlanilhaAcumuladoLida {
  const erros: ErroPlanilha[] = []
  const avisos: string[] = []
  const erro = (linha: number | null, coluna: number | null, mensagem: string) => {
    if (erros.length < MAXIMO_DE_ERROS) {
      erros.push({ linha, coluna: coluna === null ? null : letraDaColuna(coluna), mensagem })
    }
  }

  const csv = lerCsv(conteudo)
  const linhas = csv.linhas

  // 1) Linha dos períodos
  const iCabecalho = linhas.findIndex((celulas) => celulas.some((celula) => CABECALHO_PERIODO.test(celula)))
  if (iCabecalho === -1) {
    return { ok: false, erros: [{ linha: null, coluna: null, mensagem: 'Não achei a linha dos períodos ("TAXA OCUPAÇÃO – CONSOLIDADA ...").' }] }
  }
  const cabecalho = linhas[iCabecalho]
  const colunas = cabecalho.map((_, indice) => indice).filter((indice) => CABECALHO_PERIODO.test(cabecalho[indice]))
  const colunaRotulo = colunas[0] - 1
  if (colunaRotulo < 0) {
    erro(iCabecalho + 1, colunas[0], 'Os rótulos dos indicadores ficam na coluna à esquerda do primeiro período')
    return { ok: false, erros }
  }

  const textosDeValor = linhas.slice(iCabecalho + 1).flatMap((celulas) => colunas.map((indice) => celulas[indice] ?? ''))
  const decimal = detectarDecimal(textosDeValor, csv.separador === ';' ? ',' : '.')

  const periodos: PeriodoPlanilha[] = colunas.map((indice) => {
    const [, situacao, nomeBruto] = CABECALHO_PERIODO.exec(cabecalho[indice])!
    const nome = nomeBruto.replace(/\s+/g, ' ').trim()
    if (nome.length > 160) erro(iCabecalho + 1, indice, 'O nome do período deve ter no máximo 160 caracteres')
    const datas = datasDoMes(nome)
    return {
      coluna: letraDaColuna(indice),
      nome,
      dataInicio: datas?.dataInicio ?? null,
      dataFim: datas?.dataFim ?? null,
      tipoDado: situacao.toUpperCase() === 'CONSOLIDADA' ? 'REALIZADO' : 'ESPERADO',
    }
  })

  // 2) Linhas de indicador
  type Lido = { linha: number; indicador: Indicador; valores: Map<number, number> }
  const lidos: Lido[] = []
  let ignorandoPorEstabelecimento = false
  let linhasIgnoradasLgpd = 0
  let secao: 'GERAL' | 'FAIXAS' | 'DIARIA' = 'GERAL'
  let metodo = 'ARITMETICA'
  let subtabela: Indicador | null = null
  const naoReconhecidos: number[] = []

  for (let i = iCabecalho + 1; i < linhas.length; i++) {
    const celulas = linhas[i]
    const numeroDaLinha = i + 1
    const rotulo = normalizarRotulo(celulas[colunaRotulo] ?? '')
    const brutos = colunas.map((indice) => celulas[indice] ?? '')
    const temValor = brutos.some((texto) => texto !== '')

    if (rotulo === INICIO_BLOCO_POR_ESTABELECIMENTO) {
      ignorandoPorEstabelecimento = true
    }
    if (rotulo === SECAO_FAIXAS) {
      ignorandoPorEstabelecimento = false
      secao = 'FAIXAS'
      continue
    }
    if (rotulo.startsWith('DADOS DIARIA MEDIA')) {
      ignorandoPorEstabelecimento = false
      if (rotulo.includes('ARITMETICA')) metodo = 'ARITMETICA'
      else if (rotulo.includes('PONDERADA')) metodo = 'PONDERADA'
      else continue
      secao = 'DIARIA'
      subtabela = null
      continue
    }
    if (ignorandoPorEstabelecimento) {
      if (temValor) linhasIgnoradasLgpd++
      continue
    }

    let indicador: Indicador | null = null
    if (secao === 'DIARIA') {
      if (rotulo === 'TIPO') {
        subtabela = subtabelaDiaria(brutos.find((texto) => texto !== '') ?? '', metodo)
        if (!subtabela && temValor) erro(numeroDaLinha, colunas[0], 'Tabela de diária média não reconhecida')
        continue
      }
      // Na receita, a linha sem rótulo logo depois de POUSADA é o total (GERAL).
      const dimensao = TIPOS_DIARIA[rotulo] ?? (rotulo === '' && subtabela?.codigo.startsWith('RECEITA') ? 'GERAL' : undefined)
      if (subtabela && dimensao) indicador = { ...subtabela, dimensao }
    } else if (secao === 'FAIXAS') {
      const faixa = FAIXAS[rotulo.split(' ')[0]]
      if (faixa) indicador = { codigo: 'ESTABELECIMENTOS_POR_FAIXA_PERCENTUAL', unidade: '%', dimensao: faixa }
      else if (rotulo.startsWith('TOTAL')) continue
    } else {
      indicador = ROTULOS[rotulo] ?? null
    }

    if (!temValor) continue
    if (!indicador) {
      naoReconhecidos.push(numeroDaLinha)
      continue
    }

    const valores = new Map<number, number>()
    brutos.forEach((texto, posicao) => {
      if (texto === '') return
      const lido = lerValor(texto, decimal)
      if (!lido || Math.abs(lido.valor) >= 1e14) {
        erro(numeroDaLinha, colunas[posicao], `Valor inválido: "${texto}"`)
        return
      }
      // Percentual sem o símbolo % está guardado como fração (0,4849 = 48,49%).
      const valor = indicador!.unidade === '%' && !lido.percentual ? lido.valor * 100 : lido.valor
      valores.set(posicao, valor)
    })
    lidos.push({ linha: numeroDaLinha, indicador, valores })
  }

  if (linhasIgnoradasLgpd > 0) {
    avisos.push(`${linhasIgnoradasLgpd} linhas com dados de cada meio de hospedagem (nome, leitos e taxa) não foram importadas (LGPD).`)
  }
  if (naoReconhecidos.length > 0) {
    avisos.push(`Linhas com rótulo não reconhecido, não importadas: ${naoReconhecidos.join(', ')}.`)
  }

  // 3) Mesmo indicador em duas linhas: só pode repetir o mesmo valor.
  const porChave = new Map<string, Lido>()
  const iguais = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-6, Math.abs(a) * 1e-9)
  for (const lido of lidos) {
    const chave = `${lido.indicador.codigo}:${lido.indicador.dimensao ?? 'TOTAL'}`
    const anterior = porChave.get(chave)
    if (!anterior) {
      porChave.set(chave, lido)
      continue
    }
    for (const [posicao, valor] of lido.valores) {
      const valorAnterior = anterior.valores.get(posicao)
      if (valorAnterior === undefined) anterior.valores.set(posicao, valor)
      else if (!iguais(valor, valorAnterior)) {
        erro(lido.linha, colunas[posicao], `${lido.indicador.codigo} já veio na linha ${anterior.linha} com outro valor`)
      }
    }
  }

  // 4) Mesmo período em duas colunas (a planilha repete os períodos "ATUAL" no fim): só pode
  //    repetir os mesmos valores, e a coluna repetida é descartada.
  const descartadas = new Set<number>()
  periodos.forEach((periodo, posicao) => {
    const primeira = periodos.findIndex((outro) => outro.nome.toUpperCase() === periodo.nome.toUpperCase() && outro.tipoDado === periodo.tipoDado)
    if (primeira === posicao) return
    const diferentes = [...porChave.values()].filter(({ valores }) => {
      const a = valores.get(primeira)
      const b = valores.get(posicao)
      return a !== undefined && b !== undefined && !iguais(a, b)
    })
    if (diferentes.length > 0) {
      erro(iCabecalho + 1, colunas[posicao], `O período "${periodo.nome}" já está na coluna ${periodos[primeira].coluna} com outros valores (linha ${diferentes[0].linha})`)
      return
    }
    descartadas.add(posicao)
    avisos.push(`A coluna ${periodo.coluna} repete o período "${periodo.nome}" da coluna ${periodos[primeira].coluna} e foi ignorada.`)
  })

  // 5) Diárias da planilha x dias do mês
  const diarias = porChave.get('DIARIAS_DO_PERIODO:TOTAL')
  periodos.forEach((periodo, posicao) => {
    const informadas = diarias?.valores.get(posicao)
    periodo.diarias = informadas ?? null
    if (periodo.dataInicio && periodo.dataFim && informadas !== undefined) {
      const dias = Math.round((Date.parse(periodo.dataFim) - Date.parse(periodo.dataInicio)) / 86400000) + 1
      if (dias !== informadas) {
        avisos.push(`"${periodo.nome}" (coluna ${periodo.coluna}) tem ${informadas} diárias na planilha, mas o mês tem ${dias} dias.`)
      }
    }
  })

  const indicadores: IndicadorPlanilha[] = []
  for (const { linha, indicador, valores } of porChave.values()) {
    for (const [posicao, valor] of valores) {
      if (descartadas.has(posicao)) continue
      indicadores.push({
        coluna: periodos[posicao].coluna,
        linha,
        codigoIndicador: indicador.codigo,
        chaveDimensao: indicador.dimensao ?? 'TOTAL',
        unidade: indicador.unidade,
        valor,
      })
    }
  }

  const periodosMantidos = periodos.filter((_, posicao) => !descartadas.has(posicao))
  if (indicadores.length === 0 && erros.length === 0) {
    erro(iCabecalho + 2, colunaRotulo, 'Nenhum valor de indicador encontrado')
  }

  return erros.length > 0 ? { ok: false, erros } : { ok: true, periodos: periodosMantidos, indicadores, avisos }
}
