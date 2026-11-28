import { prisma } from '../../lib/prisma'

// Inventário de meios de hospedagem (RF08). Somente leitura: o cadastro não faz parte desta entrega.
// O estabelecimento é identificado por código interno + nome fantasia; o CNPJ não é usado (RN03).
export async function listarEstabelecimentos({ incluirInativos = false } = {}) {
  const [estabelecimentos, rhc] = await Promise.all([
    prisma.estabelecimento.findMany({
      where: incluirInativos ? {} : { ativo: true },
      include: { contatos: { orderBy: [{ canal: 'asc' }, { principal: 'desc' }] } },
      orderBy: { codigoInterno: 'asc' },
    }),
    prisma.inventarioRhc.findFirst({ orderBy: { atualizadoEm: 'desc' } }),
  ])

  const itens = estabelecimentos.map((item) => {
    const leitosMin = item.leitosMinPorUh?.toNumber() ?? null
    const leitosMax = item.leitosMaxPorUh?.toNumber() ?? null
    return {
      id: item.id.toString(),
      codigoInterno: item.codigoInterno,
      nomeFantasia: item.nomeFantasia,
      tipoHospedagem: item.tipoHospedagem,
      totalUh: item.totalUh,
      leitosMinPorUh: leitosMin,
      leitosMaxPorUh: leitosMax,
      leitosMedios: leitosMin === null || leitosMax === null ? null : (item.totalUh * (leitosMin + leitosMax)) / 2,
      totalLeitos: item.totalLeitos,
      ativo: item.ativo,
      contatos: item.contatos.map(({ canal, valor, principal }) => ({ canal, valor, principal })),
      semEmail: !item.contatos.some(({ canal }) => canal === 'EMAIL'),
      semWhatsApp: !item.contatos.some(({ canal }) => canal === 'WHATSAPP'),
    }
  })

  return {
    total: itens.length,
    totalUh: itens.reduce((soma, item) => soma + item.totalUh, 0),
    // Soma só quando todos têm os leitos reais; senão os números enganariam.
    totalLeitos: itens.every((item) => item.totalLeitos !== null)
      ? itens.reduce((soma, item) => soma + (item.totalLeitos ?? 0), 0)
      : null,
    estabelecimentos: itens,
    rhc: rhc
      ? {
          totalUh: rhc.totalUh,
          leitosMinPorUh: rhc.leitosMinPorUh.toNumber(),
          leitosMaxPorUh: rhc.leitosMaxPorUh.toNumber(),
          totalLeitos: rhc.totalLeitos,
          atualizadoEm: rhc.atualizadoEm,
        }
      : null,
  }
}
