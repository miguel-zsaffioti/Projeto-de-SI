import { StatusPesquisa } from '@prisma/client'
import { prisma } from './prisma'

type PesquisaComPrazo = { status: StatusPesquisa; prazoResposta: Date }

// A pesquisa aceita respostas, retificações e reenvio de link só enquanto está ABERTA
// e dentro do prazo (RN01 / RN07 / UC07).
export function pesquisaAceitaRespostas(pesquisa: PesquisaComPrazo, agora: Date = new Date()): boolean {
  return pesquisa.status === 'ABERTA' && pesquisa.prazoResposta >= agora
}

// Pesquisas abertas com o prazo vencido passam a ENCERRADA, com encerrada_em = prazo de resposta.
// É chamada nas consultas do painel, então o status gravado no banco acompanha o prazo sem agendador.
export async function encerrarPesquisasVencidas(): Promise<number> {
  return prisma.$executeRaw`
    UPDATE pesquisa
       SET status = 'ENCERRADA'::status_pesquisa,
           encerrada_em = prazo_resposta
     WHERE status = 'ABERTA'::status_pesquisa
       AND prazo_resposta < NOW()`
}
