// Leitura da planilha histórica de indicadores (UC11 / RF07), sem banco.
// Dois formatos, reconhecidos sozinhos por lerPlanilha():
//   - a aba ACUMULADO da planilha do OTO salva como CSV (ver planilhaAcumulado.ts);
//   - o modelo do sistema abaixo, com códigos e datas, para dados que não estão naquela aba.
//
// Modelo do sistema: períodos nas colunas e indicadores nas linhas, salvo como CSV (separador ";" ou ",").
//
//   indicador               ; dimensao ; unidade  ; Outubro/2025 ; Finados 2025
//   data_inicio             ;          ;          ; 2025-10-01   ; 31/10/2025
//   data_fim                ;          ;          ; 2025-10-31   ; 02/11/2025
//   tipo_dado               ;          ;          ; REALIZADO    ; REALIZADO      (linha opcional)
//   TAXA_OCUPACAO_PONDERADA ; TOTAL    ; %        ; 72,5         ; 95
//   TURISTAS_TOTAL          ;          ; turistas ; 182340       ;
//
// Célula de valor vazia = indicador não informado naquele período. Dimensão vazia = TOTAL.
// Qualquer problema de formato gera um erro com linha e coluna, e nada é importado (UC11 E1).

import { lerAbaAcumulado, pareceAbaAcumulado } from './planilhaAcumulado'

export type PeriodoPlanilha = {
  coluna: string
  nome: string
  // null quando a planilha não traz as datas (feriados e eventos da aba ACUMULADO): o
  // administrador informa na confirmação.
  dataInicio: string | null
  dataFim: string | null
  tipoDado: 'REALIZADO' | 'ESPERADO'
  // Linha "QUANTIDADE DE DIÁRIAS DO PERÍODO PESQUISADO" da aba ACUMULADO, para conferir as datas.
  diarias?: number | null
}

export type FormatoPlanilha = 'ACUMULADO' | 'MODELO_SISTEMA'

export type IndicadorPlanilha = {
  coluna: string
  linha: number
  codigoIndicador: string
  chaveDimensao: string
  unidade: string
  valor: number
}

export type ErroPlanilha = { linha: number | null; coluna: string | null; mensagem: string }

export type PlanilhaLida =
  | { ok: true; formato: FormatoPlanilha; periodos: PeriodoPlanilha[]; indicadores: IndicadorPlanilha[]; avisos: string[] }
  | { ok: false; erros: ErroPlanilha[] }

const MAXIMO_DE_ERROS = 50
const CODIGO = /^[A-Z][A-Z0-9_]{0,99}$/
const DIMENSAO = /^[A-Z0-9_]{1,100}$/

export function letraDaColuna(indice: number): string {
  let resultado = ''
  let numero = indice + 1
  while (numero > 0) {
    const resto = (numero - 1) % 26
    resultado = String.fromCharCode(65 + resto) + resultado
    numero = Math.floor((numero - 1) / 26)
  }
  return resultado
}

function detectarSeparador(primeiraLinha: string): ';' | ',' {
  return (primeiraLinha.match(/;/g)?.length ?? 0) >= (primeiraLinha.match(/,/g)?.length ?? 0) ? ';' : ','
}

// CSV simples com aspas (RFC 4180): campos entre aspas podem ter separador, quebra de linha e "" para aspas.
export function lerCsv(conteudo: string): { linhas: string[][]; separador: ';' | ',' } {
  const texto = conteudo.replace(/^﻿/, '')
  const separador = detectarSeparador(texto.split(/\r?\n/, 1)[0] ?? '')
  const linhas: string[][] = []
  let linha: string[] = []
  let campo = ''
  let entreAspas = false

  for (let i = 0; i < texto.length; i++) {
    const caractere = texto[i]
    if (entreAspas) {
      if (caractere === '"' && texto[i + 1] === '"') {
        campo += '"'
        i++
      } else if (caractere === '"') {
        entreAspas = false
      } else {
        campo += caractere
      }
    } else if (caractere === '"') {
      entreAspas = true
    } else if (caractere === separador) {
      linha.push(campo)
      campo = ''
    } else if (caractere === '\n' || caractere === '\r') {
      if (caractere === '\r' && texto[i + 1] === '\n') i++
      linha.push(campo)
      linhas.push(linha)
      linha = []
      campo = ''
    } else {
      campo += caractere
    }
  }
  if (campo !== '' || linha.length > 0) {
    linha.push(campo)
    linhas.push(linha)
  }
  return { linhas: linhas.map((celulas) => celulas.map((celula) => celula.trim())), separador }
}

function lerData(valor: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor)
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valor)
  const partes = iso ? [iso[1], iso[2], iso[3]] : br ? [br[3], br[2], br[1]] : null
  if (!partes) return null
  const dia = `${partes[0]}-${partes[1]}-${partes[2]}`
  const data = new Date(`${dia}T00:00:00Z`)
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === dia ? dia : null
}

// Números conforme o separador do CSV:
// - ";" (Excel em português): vírgula é decimal e ponto é milhar: 72,5 · 1.182.340 · 1.234,5.
//   Sem vírgula, ponto só é milhar no formato 1.234 / 1.234.567; nos demais casos é decimal (72.5).
// - ",": ponto é decimal (72.5); vírgula só aparece em campo entre aspas, como milhar ("1,234.5").
// %, R$ e espaços são ignorados.
export function lerNumero(valor: string, separador: ';' | ',' = ';'): number | null {
  let texto = valor.replace(/[%\s]/g, '').replace(/^R\$/i, '')
  if (!/^-?[\d.,]+$/.test(texto)) return null

  if (separador === ';') {
    if (texto.includes(',')) {
      texto = texto.replace(/\./g, '').replace(',', '.')
    } else if (/^-?\d{1,3}(\.\d{3})+$/.test(texto)) {
      texto = texto.replace(/\./g, '')
    }
  } else {
    texto = texto.replace(/,/g, '')
  }

  if (!/^-?\d+(\.\d+)?$/.test(texto)) return null
  const numero = Number(texto)
  return Number.isFinite(numero) ? numero : null
}

const normalizar = (valor: string) =>
  valor
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '_')

export function lerPlanilha(conteudo: string): PlanilhaLida {
  if (pareceAbaAcumulado(conteudo)) {
    const lida = lerAbaAcumulado(conteudo)
    return lida.ok ? { ...lida, formato: 'ACUMULADO' } : lida
  }
  return lerPlanilhaHistorica(conteudo)
}

export function lerPlanilhaHistorica(conteudo: string): PlanilhaLida {
  const erros: ErroPlanilha[] = []
  const erro = (linha: number | null, coluna: number | null, mensagem: string) => {
    if (erros.length < MAXIMO_DE_ERROS) {
      erros.push({ linha, coluna: coluna === null ? null : letraDaColuna(coluna), mensagem })
    }
  }

  const csv = lerCsv(conteudo)
  const linhas = csv.linhas.filter((celulas) => celulas.some((celula) => celula !== ''))
  if (linhas.length < 4) {
    return { ok: false, erros: [{ linha: null, coluna: null, mensagem: 'Arquivo vazio ou incompleto: são esperadas as linhas de cabeçalho, data_inicio, data_fim e ao menos um indicador.' }] }
  }

  // Linha 1: cabeçalho
  const cabecalho = linhas[0]
  const esperado = ['indicador', 'dimensao', 'unidade']
  esperado.forEach((nome, indice) => {
    if (normalizar(cabecalho[indice] ?? '') !== nome) {
      erro(1, indice, `A coluna ${letraDaColuna(indice)} da linha 1 deve ser "${nome}"`)
    }
  })
  const colunasDePeriodo = cabecalho.map((_, indice) => indice).filter((indice) => indice >= 3)
  if (colunasDePeriodo.length === 0) {
    erro(1, 3, 'Nenhum período encontrado: os períodos ficam nas colunas a partir da D')
  }

  // Linhas 2 a 4: dados dos períodos
  const linhaDe = (rotulo: string) => linhas.findIndex((celulas, indice) => indice > 0 && indice < 4 && normalizar(celulas[0] ?? '') === rotulo)
  const iInicio = linhaDe('data_inicio')
  const iFim = linhaDe('data_fim')
  const iTipo = linhaDe('tipo_dado')
  if (iInicio === -1) erro(2, 0, 'Falta a linha "data_inicio" logo abaixo do cabeçalho')
  if (iFim === -1) erro(3, 0, 'Falta a linha "data_fim"')
  if (erros.length > 0) return { ok: false, erros }

  const periodos: PeriodoPlanilha[] = []
  const vistos = new Set<string>()
  for (const indice of colunasDePeriodo) {
    const nome = cabecalho[indice] ?? ''
    const textoInicio = linhas[iInicio][indice] ?? ''
    const textoFim = linhas[iFim][indice] ?? ''
    const textoTipo = (iTipo === -1 ? '' : linhas[iTipo][indice] ?? '').toUpperCase()

    if (!nome) erro(1, indice, 'Informe o nome do período')
    else if (nome.length > 160) erro(1, indice, 'O nome do período deve ter no máximo 160 caracteres')
    const dataInicio = lerData(textoInicio)
    const dataFim = lerData(textoFim)
    if (!dataInicio) erro(iInicio + 1, indice, `Data de início inválida: "${textoInicio}" (use AAAA-MM-DD ou DD/MM/AAAA)`)
    if (!dataFim) erro(iFim + 1, indice, `Data de fim inválida: "${textoFim}" (use AAAA-MM-DD ou DD/MM/AAAA)`)
    if (dataInicio && dataFim && dataFim < dataInicio) erro(iFim + 1, indice, 'A data de fim não pode ser anterior à de início')
    const tipoDado = textoTipo === '' ? 'REALIZADO' : textoTipo
    if (tipoDado !== 'REALIZADO' && tipoDado !== 'ESPERADO') erro(iTipo + 1, indice, 'tipo_dado deve ser REALIZADO ou ESPERADO')

    const chave = JSON.stringify([nome, dataInicio, dataFim, tipoDado])
    if (vistos.has(chave)) erro(1, indice, 'Período repetido na planilha')
    vistos.add(chave)

    periodos.push({
      coluna: letraDaColuna(indice),
      nome,
      dataInicio: dataInicio ?? '',
      dataFim: dataFim ?? '',
      tipoDado: tipoDado as PeriodoPlanilha['tipoDado'],
    })
  }

  // Demais linhas: indicadores
  const inicioIndicadores = Math.max(iInicio, iFim, iTipo) + 1
  const indicadores: IndicadorPlanilha[] = []
  const chavesIndicador = new Set<string>()

  for (let i = inicioIndicadores; i < linhas.length; i++) {
    const celulas = linhas[i]
    const numeroDaLinha = i + 1
    const codigo = (celulas[0] ?? '').toUpperCase()
    const dimensao = ((celulas[1] ?? '') || 'TOTAL').toUpperCase()
    const unidade = celulas[2] ?? ''

    if (!CODIGO.test(codigo)) {
      erro(numeroDaLinha, 0, `Código de indicador inválido: "${celulas[0] ?? ''}" (use letras maiúsculas, números e _, ex.: TURISTAS_TOTAL)`)
      continue
    }
    if (!DIMENSAO.test(dimensao)) erro(numeroDaLinha, 1, `Dimensão inválida: "${celulas[1]}"`)
    if (!unidade) erro(numeroDaLinha, 2, 'Informe a unidade (ex.: %, turistas, R$)')
    else if (unidade.length > 40) erro(numeroDaLinha, 2, 'A unidade deve ter no máximo 40 caracteres')

    const chave = `${codigo}:${dimensao}`
    if (chavesIndicador.has(chave)) erro(numeroDaLinha, 0, `Indicador ${codigo} (${dimensao}) repetido`)
    chavesIndicador.add(chave)

    if (celulas.length > cabecalho.length && celulas.slice(cabecalho.length).some((celula) => celula !== '')) {
      erro(numeroDaLinha, cabecalho.length, 'Valor em coluna sem período no cabeçalho')
    }

    colunasDePeriodo.forEach((indice, posicao) => {
      const texto = celulas[indice] ?? ''
      if (texto === '') return
      const valor = lerNumero(texto, csv.separador)
      if (valor === null || Math.abs(valor) >= 1e14) {
        erro(numeroDaLinha, indice, `Valor inválido: "${texto}"`)
        return
      }
      indicadores.push({
        coluna: periodos[posicao].coluna,
        linha: numeroDaLinha,
        codigoIndicador: codigo,
        chaveDimensao: dimensao,
        unidade,
        valor,
      })
    })
  }

  if (indicadores.length === 0 && erros.length === 0) {
    erro(inicioIndicadores + 1, 0, 'Nenhum valor de indicador encontrado')
  }

  return erros.length > 0 ? { ok: false, erros } : { ok: true, formato: 'MODELO_SISTEMA', periodos, indicadores, avisos: [] }
}
