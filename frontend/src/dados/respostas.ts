export type StatusConviteTela = 'RESPONDIDO' | 'ENVIADO' | 'PENDENTE'

export type PesquisaTela = {
  id: string
  codigo: string
  titulo: string
}

export type ConviteTela = {
  id: string
  estabelecimento: string
  status: StatusConviteTela
  respondidoEm: string | null
}

export const TAMANHO_PAGINA = 6

export function formatarDataHora(iso: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(iso))
}

export function percentual(parte: number, total: number) {
  if (total === 0) return 0
  return Math.round((parte / total) * 100)
}

export function montarCsv(convites: ConviteTela[], nomePesquisa: string) {
  const cabecalho = ['Estabelecimento', 'Pesquisa', 'Data e hora da resposta', 'Status']
  const linhas = convites.map((convite) => [
    convite.estabelecimento,
    nomePesquisa,
    convite.respondidoEm ? formatarDataHora(convite.respondidoEm) : '',
    convite.status === 'RESPONDIDO' ? 'Respondido' : convite.status === 'ENVIADO' ? 'Enviado' : 'Pendente',
  ])
  return [cabecalho, ...linhas]
    .map((colunas) =>
      colunas
        .map((valor) => (/[",\n]/.test(valor) ? `"${valor.replace(/"/g, '""')}"` : valor))
        .join(','),
    )
    .join('\n')
}

export function baixarCsv(conteudo: string, nomeArquivo: string) {
  const arquivo = new Blob([`\uFEFF${conteudo}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(arquivo)
  const link = document.createElement('a')
  link.href = url
  link.download = nomeArquivo
  link.click()
  URL.revokeObjectURL(url)
}
