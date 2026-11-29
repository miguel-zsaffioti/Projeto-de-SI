// Horário de Brasília: prazos e respostas seguem o fuso do OTO, não o do navegador.
const FUSO = 'America/Sao_Paulo'

export function formatarDataHora(iso: string) {
  const data = new Date(iso)
  const dia = data.toLocaleDateString('pt-BR', { timeZone: FUSO })
  const hora = data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO })
  return `${dia} às ${hora}`
}

// Datas sem hora (YYYY-MM-DD) vindas da API: lê direto, sem fuso.
export function formatarData(iso: string) {
  const [ano, mes, dia] = iso.slice(0, 10).split('-')
  return `${dia}/${mes}/${ano}`
}

export function percentual(parte: number, total: number) {
  if (total === 0) return 0
  return Math.round((parte / total) * 100)
}

export function numeroBr(valor: number, casas = 0) {
  return valor.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })
}

function campoCsv(valor: string) {
  if (/[",;\n]/.test(valor)) return `"${valor.replace(/"/g, '""')}"`
  return valor
}

export function montarCsv(linhas: string[][]) {
  return linhas.map((colunas) => colunas.map(campoCsv).join(',')).join('\n')
}

export function baixarBlob(arquivo: Blob, nomeArquivo: string) {
  const url = URL.createObjectURL(arquivo)
  const link = document.createElement('a')
  link.href = url
  link.download = nomeArquivo
  link.click()
  URL.revokeObjectURL(url)
}

export function baixarCsv(conteudo: string, nomeArquivo: string) {
  baixarBlob(new Blob([`﻿${conteudo}`], { type: 'text/csv;charset=utf-8' }), nomeArquivo)
}

export function nomeDeArquivo(texto: string) {
  return texto.toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
}
