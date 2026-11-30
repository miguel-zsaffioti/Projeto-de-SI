# OTO — Olympia Tourist System: Módulo de Pesquisas

Projeto desenvolvido na disciplina de **Projeto e Desenvolvimento de Sistemas de Informação**.

Sistema para o Observatório de Turismo de Olímpia (OTO): o administrador cria pesquisas de ocupação, envia um link único para cada meio de hospedagem, acompanha quem respondeu, calcula os indicadores (taxa de ocupação, diária média, RevPAR, receita estimada) e exporta os resultados.

Licença: [MIT](LICENSE) · Créditos: [equipe](#créditos)

---

## Stack

| Camada | Tecnologia |
|---|---|
| Frontend | React 18 + Vite + **TypeScript** |
| Backend | Node.js + Express.js + **TypeScript** + **Prisma ORM** |
| Banco de dados | PostgreSQL 16 |
| Infra local | Docker + Docker Compose |

---

## Pré-requisitos

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (inclui Docker Compose)
- [Node.js 20+](https://nodejs.org/) (para desenvolvimento local sem Docker)

---

## Subindo o ambiente completo (Docker)

```bash
# 1. Clone o repositório
git clone https://github.com/miguel-zsaffioti/Projeto-de-SI.git
cd Projeto-de-SI

# 2. Suba todos os serviços
docker compose up --build
```

| Serviço | URL |
|---|---|
| Frontend | http://localhost:5173 |
| Backend (API) | http://localhost:3001 |
| Health check | http://localhost:3001/health |
| PostgreSQL | localhost:5432 (usuário: `oto_user`, senha: `oto_pass`, db: `oto`) |

> Ao subir, o backend aplica as migrations de `backend/prisma/migrations` (`prisma migrate deploy`): tabelas, índices únicos parciais, CHECKs e as views `vw_acompanhamento_pesquisa` e `vw_indicadores_exportacao`. O arquivo `database/schema.sql` **não** é executado pelo Docker; ele é só a referência do modelo.
>
> **Banco criado antes das migrations** (com `db push`): rode `docker compose down -v` para recriar o volume, ou marque a migration inicial como aplicada e aplique o resto:
> `docker compose exec backend npx prisma migrate resolve --applied 20261128120000_init && docker compose exec backend npx prisma migrate deploy`.

Para parar:
```bash
docker compose down
```

Para parar e apagar os dados do banco:
```bash
docker compose down -v
```

---

## Desenvolvimento local (sem Docker)

### Backend

```bash
cd backend
cp .env.example .env     # ajuste DATABASE_URL se necessário
npm install
npm run db:deploy        # aplica as migrations no banco (tabelas, índices parciais, CHECKs e views)
npm run db:seed          # popula admin, inventário, RHC e parâmetros
npm run dev              # inicia com tsx --watch, hot-reload
```

#### Comandos Prisma úteis

```bash
npm run db:deploy    # aplica as migrations de prisma/migrations (é o que o Docker e o CI usam)
npm run db:migrate   # cria e aplica uma migration nova depois de alterar o schema.prisma
npm run db:push      # só para protótipo: aplica o schema.prisma sem migration e SEM views/índices parciais
npm run db:studio    # abre o Prisma Studio (UI do banco)
npm run db:generate  # regenera o Prisma Client
npm run db:seed      # dados iniciais (pode rodar várias vezes sem duplicar)
npm run db:seed:demo # cria uma pesquisa de teste e imprime os links únicos
npm run testar       # roteiro guiado de testes (com a API rodando); "npm run testar -- 4" roda só a parte 4
npm test             # testes unitários do cálculo dos indicadores (não precisa de banco nem API)
```

Com Docker, rode o seed dentro do container: `docker compose exec backend npm run db:seed`.

#### Dados do seed

| Dado | Conteúdo |
|---|---|
| Administrador | `admin@oto.local` / `Admin@123` (mude com `ADMIN_EMAIL`, `ADMIN_SENHA`, `ADMIN_NOME`) |
| Inventário | 13 meios de hospedagem fictícios (resorts, hotéis, pousadas, flat, hostel) com e-mail e WhatsApp |
| RHC | 850 UH, 2 a 4 leitos por UH |
| Parâmetros | day use 15,15% e diária média de exemplo por tipo (aritmética e ponderada) |

---

## API

Erros sempre seguem o formato `{ "erro": "mensagem", "codigo": "CODIGO", "campos": [{ "campo", "mensagem" }] }`.  
IDs são devolvidos como texto (`"1"`).

### Login do administrador (UC01)

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/auth/login` | Body `{ "email", "senha" }` → `{ token, administrador }` |
| GET | `/api/auth/me` | Header `Authorization: Bearer <token>` → dados do admin logado |

Credenciais erradas retornam `401 CREDENCIAIS_INVALIDAS` com mensagem genérica. Rotas protegidas sem token válido retornam `401 NAO_AUTENTICADO` (o front deve redirecionar para o login).

```bash
curl -X POST http://localhost:3001/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@oto.local","senha":"Admin@123"}'
```

### Inventário de meios de hospedagem (RF08)

Exige login. Somente leitura: o inventário é carregado pelo seed e não há cadastro nesta entrega.
O estabelecimento é identificado por código interno + nome fantasia; o CNPJ não é usado (RN03).

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/estabelecimentos` | Meios de hospedagem ativos (os que recebem a pesquisa), com contatos, UH e leitos, e o RHC |
| GET | `/api/estabelecimentos?incluirInativos=true` | Inclui os inativos |

`tipoHospedagem`: `HOTEL`, `HOTEL_FAZENDA`, `RESORT`, `POUSADA`, `FLAT`, `HOSTEL` ou `OUTRO` (RF08). Hotel fazenda, flat e hostel entram na taxa de ocupação geral, mas não nas UH nem na receita do RevPAR GERAL, como na planilha do OTO.
Cada item traz também `totalLeitos` (leitos reais, coluna LEITOS da aba MH), que pode ser `null`; o total geral de leitos só vem preenchido quando todos têm o dado.
Cada item traz `semEmail` e `semWhatsApp`, para a tela de Nova pesquisa avisar quem não receberá o e-mail automático (UC03 E1).

### Pesquisas e links únicos (UC02 / UC03)

Rotas do administrador: exigem `Authorization: Bearer <token>` (sem token válido: `401 NAO_AUTENTICADO`).

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/pesquisas` | Cria a pesquisa e gera um link único para cada meio de hospedagem ativo do inventário |
| GET | `/api/pesquisas` | Lista as pesquisas (mais recentes primeiro) com os períodos (`id`, `nome`, datas, `tipoDado`) e totais de períodos, convites e respondidos |
| GET | `/api/pesquisas/prazo-sugerido` | Prazo padrão de 5 dias úteis a partir de agora, para pré-preencher a tela |
| GET | `/api/pesquisas/:pesquisaId` | Detalhe: períodos, quem criou, `aceitaRespostas` e resumo dos convites (pendentes, enviados, respondidos, com falha de e-mail) |
| POST | `/api/pesquisas/:pesquisaId/encerrar` | Encerra a pesquisa antes do prazo (grava `ENCERRADA` e `encerradaEm`) |

**Encerramento:** a pesquisa aceita respostas enquanto está `ABERTA` e dentro do prazo. Quando o prazo vence, a próxima consulta ao painel (`GET /api/pesquisas` ou `GET /api/pesquisas/:id`) grava `ENCERRADA` com `encerradaEm` igual ao prazo; não é preciso agendador. Encerrar de novo retorna `422 PESQUISA_JA_ENCERRADA`. Depois de encerrada, o formulário retorna `410 PESQUISA_ENCERRADA`, mas o administrador continua podendo corrigir campos (UC08 / RN10).

Body do `POST /api/pesquisas`:

```json
{
  "tipo": "CONSOLIDADA",
  "periodos": [
    { "nome": "Outubro/2026", "dataInicio": "2026-10-01", "dataFim": "2026-10-31", "tipoDado": "REALIZADO" },
    { "nome": "Finados 2026", "dataInicio": "2026-10-31", "dataFim": "2026-11-02", "tipoDado": "REALIZADO" }
  ],
  "prazoResposta": "2026-11-27"
}
```

- `codigo` (opcional): número no padrão do OTO, `NNN/AA` (aceita `001-26`). Sem ele, o sistema usa o próximo número do ano de abertura (`001/26`, `002/26`...). Número repetido: `409 CODIGO_DUPLICADO`.
- `titulo` (opcional, até 200 caracteres): sem ele, vira `PESQUISA TO <TIPO> <PERÍODOS>`, como nos formulários (ex.: `PESQUISA TO CONSOLIDADA DEZEMBRO 2025, NATAL 2025 E ANO NOVO 2025/2026`). Número e título aparecem nas listas, no formulário e no assunto do e-mail.
- `tipo`: `CONSOLIDADA` ou `EXPECTATIVA`. `tipoDado` de cada período: `REALIZADO` ou `ESPERADO`.
- Datas no formato `AAAA-MM-DD`; a data de fim pode ser igual à de início, mas não anterior. Não pode repetir o mesmo período na pesquisa.
- O `tipo` é o rótulo principal e cada período tem o seu `tipoDado`, então a mesma pesquisa pode misturar realizado e esperado (como o formulário 001/26: Dezembro, Natal e Ano Novo realizados + Carnaval esperado). Precisa de ao menos um período do tipo principal (`CONSOLIDADA` → `REALIZADO`, `EXPECTATIVA` → `ESPERADO`); senão, `400` apontando `periodos.0.tipoDado`. O formulário devolve o `tipoDado` de cada período, para a tela perguntar "taxa de ocupação" ou "taxa esperada".
- `prazoResposta` é opcional: sem ele, vale 5 dias úteis após a abertura (hoje só sábado e domingo são dias não úteis; a regra está isolada em `backend/src/lib/diasUteis.ts`, onde dá para incluir feriados). Aceita `AAAA-MM-DD` (vale até 23:59:59 de Brasília desse dia) ou data e hora ISO, e precisa ser futuro.
- Períodos que já existem (mesmo nome, datas e tipo de dado) são reaproveitados.

Resposta `201`: `pesquisa` (com `periodos` e `ordemExibicao`), `totalConvites`, `envio` e `convites[]`.

**Envio automático (UC03):** ao criar, o sistema envia o link por e-mail ao contato cadastrado de cada estabelecimento e prepara a mensagem pronta de WhatsApp para quem tem WhatsApp. Cada convite traz:

- `status`: `ENVIADO` se o e-mail saiu, senão `PENDENTE`;
- `link`: `<BASE_URL>/responder/<token>`;
- `email`: `{ status: "ENVIADO", para }`, `{ status: "FALHOU", para, erro }` ou `{ status: "SEM_CONTATO" }` (UC03 E1: sem e-mail, fica só na lista de WhatsApp);
- `whatsapp`: `{ status: "PREPARADO", numero, mensagem, linkWhatsApp }` (o admin clica e envia), `{ status: "CONTATO_INVALIDO", numero, erro }` ou `{ status: "SEM_CONTATO" }`.

`envio` resume o lote: `smtpConfigurado`, `emailsEnviados`, `emailsComFalha`, `semEmail` e `mensagensWhatsApp`. Uma falha de e-mail não desfaz a criação: fica registrada como `FALHOU` (UC03 E2) e o admin reenvia pelo UC07. Sem SMTP configurado, a pesquisa é criada e todos os e-mails ficam `FALHOU` com o motivo.

**Como o link é formado:** o token é um HMAC-SHA256 do par (id da pesquisa, id do estabelecimento) com o segredo `LINK_TOKEN_SECRET` (se não existir, usa o `JWT_SECRET`). O banco guarda só o hash do token (RNF03). Como o token é reproduzível, o reenvio (RN08) refaz o mesmo link com `gerarTokenConviteDeterministico(pesquisaId, estabelecimentoId, env.linkTokenSecret)` e `<BASE_URL>/responder/<token>`, sem gerar link novo. Cada convite é único por pesquisa e estabelecimento.

> **Atenção ao segredo:** trocar `LINK_TOKEN_SECRET` (ou o `JWT_SECRET`, se for ele o usado) invalida os links das pesquisas já criadas. Use um segredo próprio e não o troque durante uma pesquisa aberta.

| Status | Código | Quando |
|---|---|---|
| 400 | `DADOS_INVALIDOS` | Tipo ausente/inválido, sem períodos, tipo de dado incompatível com o tipo da pesquisa, data inválida ou fim antes do início, período repetido, prazo inválido ou no passado |
| 401 | `NAO_AUTENTICADO` | Sem token ou token expirado |
| 422 | `INVENTARIO_VAZIO` | Não há meio de hospedagem ativo no inventário |

### Formulário de resposta (UC04 / UC05)

Público, sem login. O `token` é a parte final do link único (`/responder/<token>`).

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/formulario/:token` | Nome fantasia, períodos da pesquisa e a resposta anterior (ou `null`) |
| POST | `/api/formulario/:token/resposta` | Envia a resposta; se já existir, retifica e grava o histórico |

Body do POST:

```json
{
  "ocupacoes": [
    { "periodoId": "1", "taxaOcupacao": 72.5 },
    { "periodoId": "2", "taxaOcupacao": 95 }
  ],
  "preferenciaBoletim": "EMAIL",
  "emailConfirmacao": "gerente@hotel.com"
}
```

- `preferenciaBoletim`: `NAO_QUERO`, `WHATSAPP`, `EMAIL` ou `OUTRO`. `emailConfirmacao` é obrigatório só com `EMAIL`; `preferenciaBoletimOutro` (texto do "Outro:", até 200 caracteres) é obrigatório só com `OUTRO`. Com outra preferência, os dois são gravados vazios.
- Uma taxa de 0 a 100 é obrigatória para cada período da pesquisa.
- `201` na primeira resposta, `200` na retificação (`retificada: true`, `camposAlterados`).

| Status | Código | Quando |
|---|---|---|
| 400 | `DADOS_INVALIDOS` | Taxa vazia/fora de 0–100, período faltando ou de outra pesquisa, e-mail ausente |
| 404 | `LINK_INVALIDO` | Token não existe |
| 410 | `PESQUISA_ENCERRADA` | Pesquisa fechada ou prazo vencido |

Para testar: `npm run db:seed:demo` imprime um link por estabelecimento; use o token no GET/POST.

### Correção de resposta pelo administrador (UC08)

Exige login (`Authorization: Bearer <token>`). O admin corrige **um campo por vez**, mesmo com a pesquisa encerrada; cada alteração vai para o histórico com o admin, a data/hora e o valor anterior.

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/respostas` | Lista as respostas para a auditoria, com filtros (abaixo) |
| GET | `/api/respostas/:respostaId` | Resposta com estabelecimento e taxas por período |
| PATCH | `/api/respostas/:respostaId` | Corrige ou apaga um campo |
| GET | `/api/respostas/:respostaId/historico` | Alterações da resposta, a mais recente primeiro (estabelecimento e admin) |
| GET | `/api/respostas/historico` | Histórico geral de todas as respostas, o mais recente primeiro |

Filtros do `GET /api/respostas` (todos opcionais; `TODAS`/`TODOS` ou vazio = sem filtro):
`tipo` (`CONSOLIDADA`, `EXPECTATIVA`), `status` (`COMPLETA` = nenhuma taxa apagada, `EXCLUIDO` = ao menos uma taxa apagada
pelo admin), `pesquisaId`, `busca` (nome fantasia ou código interno), `pagina` (padrão 1) e `limite` (padrão 50, máx. 200).
Cada item traz a resposta, `pesquisa` (`id`, `tipo`, `status`), `status`, `camposExcluidos` e `totalAlteracoes`;
o envelope traz `total`, `pagina` e `limite`.

Filtros do histórico geral: `pesquisaId`, `respostaId`, `tipo`, `autor` (`ESTABELECIMENTO`, `ADMINISTRADOR`), `pagina` e `limite`.
Cada registro traz `alteradoEm`, `autor`, `administrador`, `acao` (`CORRECAO_ADMINISTRADOR`, `CAMPO_EXCLUIDO` ou
`RETIFICACAO_ESTABELECIMENTO`), `respostaId`, `pesquisa`, `estabelecimento`, `campo`, `periodo`, `valorAnterior` e `valorNovo`.

Body do PATCH (um dos formatos):

```json
{ "campo": "taxaOcupacao", "periodoId": "1", "valor": 80 }
{ "campo": "taxaOcupacao", "periodoId": "1", "valor": null }
{ "campo": "preferenciaBoletim", "valor": "EMAIL" }
{ "campo": "emailConfirmacao", "valor": "gerente@hotel.com" }
{ "campo": "preferenciaBoletimOutro", "valor": "Pelo Instagram" }
```

Com a preferência `EMAIL`, o e-mail de confirmação não pode ser apagado, e a preferência só muda para `EMAIL` se já houver e-mail (`400 DADOS_INVALIDOS`); o banco também garante isso com um CHECK.

A resposta traz `alterado` (`false` se o valor já era esse) e `indicadoresRecalculados`: se a pesquisa já tinha indicadores calculados, corrigir uma taxa recalcula na hora. A retificação pelo próprio estabelecimento continua pelo formulário (`POST /api/formulario/:token/resposta`) enquanto a pesquisa estiver aberta.

### Painel de respondentes e reenvio de link (UC06 / UC07)

Exige login. O painel lista respondentes e pendentes de uma pesquisa, com contatos e
data da resposta. O reenvio mantém o mesmo link único do convite.

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/pesquisas/:pesquisaId/respondentes` | Resumo e lista de respondentes/pendentes |
| GET | `/api/pesquisas/:pesquisaId/respondentes?status=PENDENTES` | Só quem ainda não respondeu (UC06 passo 4). Também aceita `PENDENTE`, `ENVIADO` e `RESPONDIDO` |
| POST | `/api/pesquisas/:pesquisaId/respondentes/reenviar` | Reenvia por e-mail ou prepara mensagem para WhatsApp |

Cada item do painel traz o `status` gravado no banco (`PENDENTE` = nada saiu ainda, `ENVIADO`, `RESPONDIDO`),
`respostaId` (para abrir a resposta e corrigir pelo UC08; `null` se não respondeu), `respondidoEm`, `ultimoEnvioEm`,
`ultimaTentativa` (`canal`, `status`, `tentadoEm`, `erro`), `falhaNoEmail` e os contatos.
O `resumo` traz `total`, `respondentes`, `pendentes` (não responderam), `enviados`, `naoEnviados` e `comFalhaNoEmail`.

Body do reenvio (um dos formatos):

```json
{ "conviteIds": ["1", "2"], "canal": "EMAIL" }
{ "todosPendentes": true, "canal": "WHATSAPP" }
```

O link **não** é enviado pelo cliente: o servidor refaz o mesmo link único de cada convite
(`gerarTokenConviteDeterministico`) e confere com o hash guardado antes de enviar (RN08).
Só é possível reenviar com a pesquisa `ABERTA` e dentro do prazo (senão, `422 PESQUISA_ENCERRADA`).

Cada item de `resultados` traz o próprio `status`, e um item com problema não interrompe o lote:

| `status` | Quando |
|---|---|
| `ENVIADO` | E-mail aceito pelo SMTP |
| `PREPARADO` | Mensagem de WhatsApp pronta: `mensagem`, `link` e `linkWhatsApp` (`wa.me` com o texto preenchido) |
| `FALHOU` | O SMTP recusou; o motivo vai em `mensagem` e fica em `tentativa_envio.mensagem_erro` |
| `SEM_CONTATO` | Sem contato do canal (ou WhatsApp inválido); `sugestaoCanal` indica o outro canal, se existir (UC07 E1) |
| `JA_RESPONDEU` | O estabelecimento já respondeu; nada é enviado |
| `LINK_INDISPONIVEL` | O link não pôde ser refeito (segredo dos links trocado) |

`resumo` traz a contagem de cada status.

Para e-mail, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`,
`SMTP_PASS` e `SMTP_FROM`. Sem SMTP configurado, a API retorna
`503 SMTP_NAO_CONFIGURADO` em vez de registrar um falso envio.

**Registro das tentativas:** cada envio vira uma linha em `tentativa_envio`. E-mail aceito pelo SMTP fica
`ENVIADO` (com o id da mensagem em `identificador_provedor`) e o convite passa a `ENVIADO`. Se o SMTP recusar,
a tentativa fica `FALHOU` com o motivo em `mensagem_erro`, o convite mantém o status e o lote continua
para os próximos (cada item traz o próprio `status`). WhatsApp fica sempre `PREPARADO` (RN04).

### Indicadores (UC09)

Exige login. Cada cálculo cria uma nova execução por período; as anteriores ficam guardadas.

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/pesquisas/:pesquisaId/indicadores/calcular` | Calcula todos os períodos com os parâmetros ativos |
| GET | `/api/pesquisas/:pesquisaId/indicadores` | Último cálculo de cada período (`status: null` se ainda não calculou) |

Cada período traz `status` (`CONCLUIDO` ou `FALHOU` quando ninguém respondeu aquele período), `mensagem` (ex.: RevPAR pendente por falta de diária média, receita GERAL pendente ou falta dos leitos reais no inventário) e a lista `indicadores` com `{ codigo, dimensao, valor, unidade }`:

| Código | Dimensão | O que é |
|---|---|---|
| `TAXA_OCUPACAO_PONDERADA` | TOTAL | Σ(taxa × UH) / Σ UH dos respondentes |
| `TURISTAS_RESPONDENTES`, `TURISTAS_NAO_RESPONDENTES`, `TURISTAS_MEIOS_REGULARES` | TOTAL | Leitos médios × taxa × diárias (não respondentes: leitos médios dos MH que não responderam × taxa ponderada × diárias) |
| `TURISTAS_RHC` | TOTAL | Leitos médios do RHC × taxa ponderada × diárias |
| `TURISTAS_DAY_USE`, `TURISTAS_DAY_USE_POR_DIA` | TOTAL | Hospedados por dia / (1 − % day use) − hospedados por dia |
| `TURISTAS_TOTAL`, `TURISTAS_POR_DIA` | TOTAL | Regulares + RHC + day use |
| `COBERTURA_ESTABELECIMENTOS` | TOTAL | % dos meios de hospedagem que responderam |
| `COBERTURA_LEITOS` | TOTAL | Leitos médios dos respondentes / (leitos médios dos MH + do RHC), a linha "% LEITOS DOS RESPONDENTES – MÉDIA" |
| `COBERTURA_LEITOS_REAIS` | TOTAL | Leitos reais dos respondentes / (leitos reais dos MH + do RHC), a linha "% DOS LEITOS RESPONDENTES – GERAL". Só aparece quando todo o inventário ativo e o RHC têm `totalLeitos` |
| `ESTABELECIMENTOS_RESPONDENTES`, `LEITOS_RESPONDENTES`, `LEITOS_REAIS_RESPONDENTES` | TOTAL | Base da cobertura |
| `ESTABELECIMENTOS_POR_FAIXA` | EXCELENTE, OTIMA, BOA, REGULAR, RUIM | Quantidade de respondentes nas faixas 81–100, 61–80, 41–60, 21–40 e até 20% (uma taxa com decimais entre duas faixas, como 80,5%, fica na de baixo) |
| `ESTABELECIMENTOS_POR_FAIXA_PERCENTUAL` | Mesmas faixas | % dos respondentes em cada faixa (bloco "% FAIXA DE OCUPAÇÃO DOS MH RESPONDENTES") |
| `LEITOS_REAIS_POR_FAIXA_PERCENTUAL` | Mesmas faixas | % dos leitos reais respondentes em cada faixa (só com `totalLeitos`) |
| `TAXA_OCUPACAO_POR_TIPO` | HOTEL, RESORT, POUSADA, GERAL | Taxa ponderada só daquele tipo (sem respondentes do tipo, usa a geral) |
| `REVPAR_ARITMETICA`, `REVPAR_PONDERADA` | HOTEL, RESORT, POUSADA, GERAL | Diária média × taxa do tipo (GERAL: diária GERAL × taxa ponderada geral) |
| `RECEITA_ESTIMADA_ARITMETICA`, `RECEITA_ESTIMADA_PONDERADA` | HOTEL, RESORT, POUSADA, GERAL | RevPAR × UH do tipo no inventário × diárias. GERAL é a soma das receitas de HOTEL, RESORT e POUSADA, e só aparece quando os três têm diária média no método |

Diárias do período = dias de início a fim, contando os dois (outubro = 31, 31/10 a 02/11 = 3).

| Status | Código | Quando |
|---|---|---|
| 404 | `PESQUISA_NAO_ENCONTRADA` | Pesquisa não existe |
| 422 | `SEM_RESPOSTAS` | Ninguém respondeu a pesquisa ainda |
| 422 | `PARAMETROS_AUSENTES` / `RHC_AUSENTE` / `INVENTARIO_INCOMPLETO` | Falta dado de base para o cálculo |

O cálculo fica em `backend/src/modules/indicadores/calculo.ts` (sem banco), conferido por `npm test` contra a planilha de conferência em `backend/tests/planilha-oto.ts`.

### Parâmetros de cálculo (UC10)

Exige login. Os parâmetros são o % de day use e a diária média por tipo de hospedagem (`HOTEL`, `RESORT`, `POUSADA`, `GERAL`), aritmética e ponderada (RF09).

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/parametros` | Conjunto ativo, sempre com as 8 diárias (`valor: null` = não informada) |
| PUT | `/api/parametros` | Grava novos valores; vale para os próximos cálculos |
| GET | `/api/parametros/historico` | Todos os conjuntos já gravados, o mais recente primeiro |

Body do PUT:

```json
{
  "percentualDayUse": 15.15,
  "diariasMedias": [
    { "categoria": "HOTEL", "metodo": "PONDERADA", "valor": 350.5 },
    { "categoria": "GERAL", "metodo": "ARITMETICA", "valor": null }
  ],
  "observacao": "Pesquisa de diárias de novembro"
}
```

- `percentualDayUse` de 0 a 99,99 e diária média ≥ 0, no máximo 2 casas decimais (aceita `"16,5"`). Valor inválido retorna `400 DADOS_INVALIDOS` apontando o campo (ex.: `diariasMedias.0.valor`) e nada é gravado (UC10 E1).
- Diárias não enviadas continuam com o valor atual; `valor: null` apaga a diária daquele tipo/método e o RevPAR dele fica pendente no cálculo (UC09 E2).
- Cada gravação cria um conjunto novo e desativa o anterior, então os cálculos já feitos continuam ligados aos parâmetros que usaram. O banco garante um só conjunto ativo (índice único parcial).

**Diária média por período.** Na planilha do OTO cada período tem a sua diária (da pesquisa de diária média daquele
mês ou feriado). Os parâmetros acima são o padrão; um período pode ter diárias próprias, que valem no lugar delas:

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/parametros/periodos/:periodoId` | As 8 combinações com `valorPeriodo`, `valorPadrao`, `valorUsado` e `origem` (`PERIODO`, `PARAMETROS` ou `null`) |
| PUT | `/api/parametros/periodos/:periodoId` | Grava as diárias do período; `valor: null` apaga e volta ao padrão |

Body do PUT: `{ "diariasMedias": [{ "categoria": "RESORT", "metodo": "ARITMETICA", "valor": 925.53 }] }`, com as
mesmas regras de valor dos parâmetros. Os ids dos períodos vêm de `GET /api/indicadores/periodos` ou da pesquisa.
Gravar não recalcula nada: o próximo cálculo usa os valores novos, e cada execução guarda em
`diariasMediasUsadas` as diárias que usou e a origem de cada uma. Período inexistente: `404 PERIODO_NAO_ENCONTRADO`.

### Importação de indicadores históricos (UC11)

Exige login. Importa só indicadores já calculados (RN21), salvos como **CSV**. O formato é reconhecido sozinho.

**1. Aba ACUMULADO da planilha do OTO (o caso normal).** No Excel, abra a aba ACUMULADO e use
*Salvar como → CSV UTF-8* (ou *CSV separado por ponto e vírgula*). O Excel salva só a aba aberta e grava os
números como aparecem na tela, então deixe os percentuais com 2 casas (`48,49%`) para não perder precisão.

- Períodos: a linha com `TAXA OCUPAÇÃO – CONSOLIDADA <NOME>` (realizado) ou `TAXA OCUPAÇÃO – EXPECTATIVA <NOME>`
  (esperado). O nome do período é o texto depois de CONSOLIDADA/EXPECTATIVA, como está na planilha.
- Rótulos: a coluna à esquerda do primeiro período (B). Cada rótulo vira um código; a tabela está em
  `backend/src/modules/importacoes/planilhaAcumulado.ts` (ex.: "TAXA DE OCUPAÇÃO HOTELEIRA" → `TAXA_OCUPACAO_PONDERADA`,
  "% DOS LEITOS RESPONDENTES – GERAL" → `COBERTURA_LEITOS_REAIS`, faixas → `ESTABELECIMENTOS_POR_FAIXA_PERCENTUAL`).
  Diária média, RevPAR, UH e receita viram `DIARIA_MEDIA_<METODO>`, `REVPAR_<METODO>`, `UH_POR_TIPO` e
  `RECEITA_ESTIMADA_<METODO>`, com a dimensão `HOTEL`, `RESORT`, `POUSADA` ou `GERAL` (a linha de total sem rótulo da receita é a GERAL).
- O bloco por meio de hospedagem (nome, leitos e taxa de cada um, de "MEIO DE HOSPEDAGEM" até "% FAIXA DE OCUPAÇÃO")
  **não é importado** (LGPD); a prévia avisa quantas linhas ficaram de fora. Rótulos desconhecidos também ficam de fora, com aviso.
- Percentual com `%` é lido como está; sem `%` é fração da planilha (`0,4849` = 48,49%).
- Português (`1.234,56`) ou inglês (`1,234.56`): o separador decimal é detectado pelo arquivo inteiro.
- Coluna que repete um período (os "ATUAL" do fim da aba) é ignorada se os valores forem iguais; com valores
  diferentes, é erro.
- Datas: a aba não tem. Nome de mês (`SETEMBRO 2026`, `MARÇO DE 2026`) vira o mês inteiro, e a prévia avisa se a
  linha de diárias não bate com os dias do mês. Feriados e eventos (`NATAL 2025`, `CARNAVAL 2026`) vêm com
  `precisaDatas: true` e as datas são informadas na confirmação (ver abaixo); `datasSugeridas` traz as de um
  período com o mesmo nome que já esteja no sistema.

**2. Modelo do sistema**, para dados que não estão na aba ACUMULADO. Períodos nas colunas, indicadores nas linhas:

```text
indicador;dimensao;unidade;Outubro/2025;Finados 2025
data_inicio;;;2025-10-01;31/10/2025
data_fim;;;2025-10-31;02/11/2025
tipo_dado;;;REALIZADO;REALIZADO
TAXA_OCUPACAO_PONDERADA;TOTAL;%;72,5;95
TURISTAS_TOTAL;;turistas;1.182.340;48.210
REVPAR_PONDERADA;HOTEL;R$;250,10;300
```

- Linha 1: `indicador`, `dimensao`, `unidade` e o nome de cada período (coluna D em diante).
- `data_inicio` e `data_fim` (AAAA-MM-DD ou DD/MM/AAAA) são obrigatórias; `tipo_dado` é opcional (padrão `REALIZADO`).
- Código do indicador em maiúsculas com `_` (os mesmos do cálculo, ex.: `TURISTAS_TOTAL`); dimensão vazia vale `TOTAL`.
- Separador `;` ou `,` (detectado sozinho). Com `;` (Excel em português), vírgula é decimal e ponto é milhar: `72,5`, `1.182.340`, `1.234,5`. Com `,`, ponto é decimal (`72.5`). Célula vazia = indicador não informado no período.

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/importacoes` | Lê o arquivo e devolve a **prévia** (nada é gravado em `indicador_historico` ainda) |
| GET | `/api/importacoes` | Importações feitas, com status (`PREVIA`, `IMPORTADA`, `FALHOU`) |
| GET | `/api/importacoes/:importacaoId` | Prévia ou resultado de uma importação |
| POST | `/api/importacoes/:importacaoId/confirmar` | Grava os indicadores da prévia, marcados como importados |

Body do POST (o front lê o arquivo com `FileReader.readAsText` e envia o texto; até 5 MB):

```json
{ "nomeArquivo": "historico-2024.csv", "conteudo": "indicador;dimensao;unidade;..." }
```

A prévia traz `formato` (`ACUMULADO` ou `MODELO_SISTEMA`), `avisos[]`, `periodos[]` (coluna, nome, datas, `diarias`,
`precisaDatas`, `datasSugeridas`, `totalIndicadores`, `existente`, `indicadoresJaImportados`, `temIndicadoresCalculados`),
`indicadores[]` (código, dimensão, unidade e valor por coluna), `periodosSemDatas`, `periodosParaDecidir`
(colunas que já têm indicadores importados, UC11 A1) e `arquivoJaImportado` se o mesmo arquivo já foi importado.

Formato errado retorna `422 FORMATO_INVALIDO` com `campos` apontando linha e coluna
(ex.: `{ "campo": "linha 6, coluna D", "mensagem": "Valor inválido: \"abc\"" }`), nada é importado (UC11 E1)
e a tentativa fica registrada com status `FALHOU`.

**Confirmação:** body `{ "datas": { "F": { "dataInicio": "2025-12-24", "dataFim": "2025-12-28" } }, "decisoes": { "D": "SUBSTITUIR", "E": "IGNORAR" } }`.

- `datas`: obrigatório para cada coluna de `periodosSemDatas` que não for ignorada (AAAA-MM-DD). Faltando:
  `400 DATAS_PENDENTES` apontando `datas.<coluna>`. Também serve para corrigir as datas de um mês. Se os dias não
  baterem com as diárias da planilha (Natal 2025 com 5 diárias: 24 a 28/12), a importação segue e a resposta traz
  um aviso em `avisos[]`, porque a própria planilha tem casos assim (Carnaval 2026).
- `decisoes`: a letra da coluna de cada período que já tem indicadores importados (sem conflito, `{}` basta). Um
  período sem datas na planilha só é comparado depois de receber as datas, então o conflito dele aparece na confirmação.
- Um período que já existe no sistema com o mesmo nome (sem diferenciar maiúsculas), datas e tipo é reaproveitado.

 `SUBSTITUIR` apaga os indicadores que
outras planilhas importaram para aquele período e grava os novos; `IGNORAR` não importa aquela coluna. Os
indicadores calculados pelo sistema nunca são apagados. Faltando decisão: `400 DECISAO_PENDENTE` apontando
`decisoes.<coluna>`. Tudo é gravado numa transação; confirmar de novo retorna `422 IMPORTACAO_JA_PROCESSADA`.

### Exportação CSV (UC12)

Exige login e exporta somente indicadores agregados, sem respostas individuais.

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/pesquisas/:pesquisaId/indicadores/exportar.csv` | Exporta todos os períodos com indicadores |
| GET | `/api/pesquisas/:pesquisaId/indicadores/exportar.csv?periodoIds=1,2` | Exporta períodos selecionados |

O arquivo pode reunir indicadores calculados e importados, identificados pela coluna
`origem`. Sem indicadores para o filtro, a API retorna `422 SEM_INDICADORES`.

Para montar o filtro e exportar sem escolher uma pesquisa (inclui períodos que só têm histórico importado):

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/indicadores/periodos` | Períodos com indicadores, com `calculado`, `importado` e `pesquisaIds` (`?origem=IMPORTADO` ou `CALCULADO` filtra) |
| GET | `/api/indicadores/exportar.csv?periodoIds=1,2` | CSV dos períodos escolhidos: último cálculo concluído de cada um ou, sem cálculo, o histórico importado |

### Frontend

```bash
cd frontend
npm install
npm run dev              # http://localhost:5173
```

> O banco ainda precisa do Docker (ou PostgreSQL instalado localmente).  
> Para subir só o banco via Docker: `docker compose up db`

Telas do frontend: `/login`, `/auditoria`, `/respostas`, `/indicadores`, `/nova-pesquisa`, `/parametros-e-formulas`, `/importacao-historico` e o formulário público `/responder/:token`.

---

## Testes

| Tipo | Onde | Como rodar |
|---|---|---|
| Unitários do backend | `backend/tests/` | `cd backend && npm test` (não precisa de banco nem API) |
| Roteiro da API | `backend/scripts/roteiro-testes.ts` | `cd backend && npm run testar` (com a API rodando e o seed aplicado) |
| E2E com Selenium | `tests-e2e/smoke/` | `cd tests-e2e && npm install && npm run test:smoke` (com API e frontend rodando e o Chrome instalado) |

Os testes E2E leem `FRONT_URL` (padrão `http://localhost:5173`) e `API_URL` (padrão `http://localhost:3001`).

A cada push ou pull request na `main`, o GitHub Actions (`.github/workflows/testes-ci.yml`) sobe um PostgreSQL, aplica as migrations e o seed e roda as três suítes, além do build do frontend.

---

## Estrutura do projeto

```
Projeto-de-SI/
├── .github/workflows/
│   └── testes-ci.yml           # CI: testes do backend, build do frontend e E2E Selenium
├── backend/                    # API Express.js + TypeScript + Prisma
│   ├── prisma/
│   │   ├── schema.prisma       # fonte de verdade do banco (todos os modelos OTO)
│   │   ├── migrations/         # migrations versionadas (inclui índices parciais, CHECKs e views)
│   │   ├── dados/              # inventário, RHC e parâmetros usados no seed
│   │   ├── seed.ts             # npm run db:seed
│   │   └── seed-pesquisa-demo.ts # npm run db:seed:demo (pesquisa de teste com links)
│   ├── src/
│   │   ├── index.ts            # sobe o servidor
│   │   ├── app.ts              # middlewares e rotas
│   │   ├── config/             # variáveis de ambiente
│   │   ├── errors/             # ErroHttp
│   │   ├── middlewares/        # autenticação do admin e tratamento de erros
│   │   ├── modules/
│   │   │   ├── auth/           # login do administrador (UC01)
│   │   │   ├── estabelecimentos/ # consulta do inventário (somente leitura)
│   │   │   ├── pesquisas/      # criar pesquisa e gerar links únicos (UC02 / UC03)
│   │   │   ├── envios/         # envio dos convites por e-mail e WhatsApp
│   │   │   ├── formulario/     # formulário de resposta por link único (UC04 / UC05)
│   │   │   ├── respondentes/   # painel de respondentes e reenvio (UC06 / UC07)
│   │   │   ├── respostas/      # correção pelo admin e histórico (UC08)
│   │   │   ├── indicadores/    # cálculo (calculo.ts), rotas e exportação CSV (UC09 / UC12)
│   │   │   ├── parametros/     # % de day use e diárias médias (UC10)
│   │   │   └── importacoes/    # importação do histórico em CSV (UC11)
│   │   ├── lib/
│   │   │   ├── prisma.ts       # singleton do PrismaClient
│   │   │   ├── email.ts        # envio de e-mail via SMTP (nodemailer)
│   │   │   ├── situacaoPesquisa.ts # encerramento automático pelo prazo
│   │   │   ├── diasUteis.ts    # regra de dias úteis (ponto único para incluir feriados)
│   │   │   ├── prazo.ts        # prazo padrão de 5 dias úteis (horário de Brasília)
│   │   │   └── token.ts        # geração e hash dos tokens dos links
│   │   ├── types/              # tipagem extra do Express
│   │   └── utils/              # helpers das rotas
│   ├── tests/                  # testes unitários e planilha de conferência
│   ├── scripts/                # roteiro guiado de testes (npm run testar)
│   ├── .env.example
│   ├── Dockerfile
│   └── package.json
├── frontend/                   # App React + TypeScript (Vite)
│   ├── src/
│   │   ├── main.tsx
│   │   ├── App.tsx             # rotas das telas
│   │   ├── pages/              # Login, Auditoria, Respostas, Indicadores, Pesquisa, Parâmetros, Importação, RespostaPesquisa
│   │   ├── components/         # layout do painel e marca
│   │   └── lib/                # cliente da API, sessão e formatação
│   ├── index.html
│   ├── vite.config.ts
│   ├── Dockerfile
│   └── package.json
├── tests-e2e/                  # testes de ponta a ponta com Selenium
│   ├── helpers/                # criação do navegador e login pela API
│   └── smoke/                  # suíte de fumaça (E2E-01, 03, 05, 07 e 08)
├── database/
│   └── schema.sql              # schema SQL de referência (não é executado; o banco vem das migrations)
├── docker-compose.yml
├── LICENSE
└── README.md
```

---

## Variáveis de ambiente

### Backend (`.env`)

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3001` | Porta da API |
| `DATABASE_URL` | `postgresql://oto_user:oto_pass@localhost:5432/oto` | String de conexão (Prisma) |
| `JWT_SECRET` | — (obrigatória) | Segredo para assinar o token de login |
| `JWT_EXPIRES_IN` | `8h` | Validade do token de login |
| `LINK_TOKEN_SECRET` | usa o `JWT_SECRET` | Segredo que gera os links únicos dos convites (use um próprio) |
| `BASE_URL` | `http://localhost:5173` | Endereço do frontend, usado para montar os links únicos |
| `ADMIN_EMAIL` / `ADMIN_SENHA` / `ADMIN_NOME` | `admin@oto.local` / `Admin@123` | Admin criado pelo seed |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | — / `587` / `false` | Servidor de e-mail para enviar os convites (opcional) |
| `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | — | Credenciais e remetente do e-mail. Sem SMTP, a pesquisa é criada e os envios ficam `FALHOU` |

Veja `backend/.env.example` para um modelo pronto.

### Frontend

| Variável | Padrão | Descrição |
|---|---|---|
| `VITE_API_URL` | `http://localhost:3001` | URL base da API |

---

## O que falta para a continuidade

O módulo de pesquisas cobre os casos de uso UC01 a UC12. Para seguir com o projeto, estes são os pontos em aberto:

**Para colocar em produção**
- Configurar um SMTP real (`SMTP_*`) e trocar `JWT_SECRET`, `LINK_TOKEN_SECRET` e a senha do admin padrão.
- Definir onde hospedar (API, frontend e PostgreSQL) e ajustar `BASE_URL` e `VITE_API_URL` para o endereço público.
- Substituir os dados de exemplo do seed pelos reais do OTO: inventário de meios de hospedagem, `totalLeitos` (coluna LEITOS da aba MH) e as diárias médias.

**Regras que dependem de validação com o OTO**
- Feriados no prazo de 5 dias úteis: hoje só sábado e domingo não contam. Basta preencher `FERIADOS` em `backend/src/lib/diasUteis.ts`.
- O WhatsApp não é enviado automaticamente: o sistema gera a mensagem e o link `wa.me`, e o administrador envia (RN04). Uma integração com a API do WhatsApp Business seria a evolução natural.

**Testes**
- Faltam testes automatizados para a leitura da aba ACUMULADO (`planilhaAcumulado.ts`), as datas na confirmação da importação, a diária por período e as pesquisas com períodos mistos.
- A suíte E2E cobre os cenários de fumaça (E2E-01, 03, 05, 07 e 08). Os demais cenários do Plano de Testes (regressão) ainda não foram automatizados.

**Evoluções possíveis**
- Mais de um administrador, com cadastro e recuperação de senha.
- Gráficos de série histórica dos indicadores no painel.

---

## Créditos

Projeto desenvolvido na disciplina de **Projeto e Desenvolvimento de Sistemas de Informação**, para o Observatório de Turismo de Olímpia (OTO).

| Integrante | Papel |
|---|---|
| Alessandro | QA (testes e automação E2E) |
| João Prado | Desenvolvedor Backend |
| Ligia Keiko | Desenvolvedora Frontend |
| Miguel Saffioti | Product Owner |
| Nayara | Designer UI/UX |
| Yuri Faria | Desenvolvedor Backend |

---

## Licença

Distribuído sob a licença [MIT](LICENSE). Pode ser usado, copiado, modificado e redistribuído livremente, desde que o aviso de copyright seja mantido.
