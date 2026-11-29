import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { lerPlanilha, lerPlanilhaHistorica } from '../src/modules/importacoes/planilhaHistorica'
import { confirmarImportacaoSchema, enviarPlanilhaSchema } from '../src/modules/importacoes/importacoes.schemas'

describe('TU-08 — Parser de importação histórica e rejeição atômica (RF07, UC11)', () => {
  it('lê corretamente uma planilha válida no layout matricial do sistema', () => {
    const csvValido = [
      'indicador;dimensao;unidade;Outubro/2025;Finados 2025',
      'data_inicio;;;2025-10-01;31/10/2025',
      'data_fim;;;2025-10-31;02/11/2025',
      'tipo_dado;;;REALIZADO;REALIZADO',
      'TAXA_OCUPACAO_PONDERADA;TOTAL;%;72,5;95',
      'TURISTAS_TOTAL;;turistas;182.340;',
    ].join('\n')

    const resultado = lerPlanilha(csvValido)

    assert.equal(resultado.ok, true)
    if (!resultado.ok) return

    assert.equal(resultado.formato, 'MODELO_SISTEMA')
    assert.equal(resultado.periodos.length, 2)
    assert.equal(resultado.periodos[0].nome, 'Outubro/2025')
    assert.equal(resultado.periodos[0].dataInicio, '2025-10-01')
    assert.equal(resultado.periodos[1].dataInicio, '2025-10-31')
    assert.equal(resultado.periodos[1].dataFim, '2025-11-02')

    // 2 indicadores em Outubro + 1 indicador em Finados (célula vazia ignorada)
    assert.equal(resultado.indicadores.length, 3)
    assert.equal(resultado.indicadores[0].valor, 72.5)
    assert.equal(resultado.indicadores[1].valor, 95)
    assert.equal(resultado.indicadores[2].chaveDimensao, 'TOTAL')
    assert.equal(resultado.indicadores[2].valor, 182340)
  })

  it('rejeita toda a planilha se faltar linha obrigatória de data_inicio ou data_fim (UC11-E1)', () => {
    const csvSemDataFim = [
      'indicador;dimensao;unidade;Outubro/2025',
      'data_inicio;;;2025-10-01',
      'TAXA_OCUPACAO_PONDERADA;TOTAL;%;72,5',
      'TURISTAS_TOTAL;;turistas;182340',
    ].join('\n')

    const resultado = lerPlanilhaHistorica(csvSemDataFim)
    assert.equal(resultado.ok, false)
    if (resultado.ok) return
    assert.ok(resultado.erros.some((e) => e.mensagem.includes('data_fim')))
  })

  it('rejeita toda a planilha se houver erro numérico ou data invertida em qualquer célula', () => {
    const csvComErroNaUltimaLinha = [
      'indicador;dimensao;unidade;Outubro/2025;Novembro/2025',
      'data_inicio;;;2025-10-01;2025-11-30',
      'data_fim;;;2025-10-31;2025-11-01', // data_fim < data_inicio na coluna E
      'TAXA_OCUPACAO_PONDERADA;TOTAL;%;72,5;valor_invalido',
    ].join('\n')

    const resultado = lerPlanilhaHistorica(csvComErroNaUltimaLinha)
    assert.equal(resultado.ok, false)
    if (resultado.ok) return

    assert.ok(resultado.erros.some((e) => e.coluna === 'E' && e.mensagem.includes('anterior à de início')))
    assert.ok(resultado.erros.some((e) => e.coluna === 'E' && e.mensagem.includes('Valor inválido')))
  })

  it('valida extensão .csv no envio e decisões de conflito na confirmação', () => {
    assert.throws(() => enviarPlanilhaSchema.parse({ nomeArquivo: 'dados.xlsx', conteudo: 'a;b;c' }))

    const validado = confirmarImportacaoSchema.parse({
      decisoes: { D: 'SUBSTITUIR', E: 'IGNORAR' },
      datas: { F: { dataInicio: '2025-12-24', dataFim: '2025-12-28' } },
    })
    assert.equal(validado.decisoes.D, 'SUBSTITUIR')
  })
})