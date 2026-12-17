// =============================================================================
// Teste das regras da nota fiscal do Grupo VIP na Olist (Olist Envios), sem rede: CPF, produto
// "#VIP" sem estoque, pedido "PRM-…", e o que a trava de escrita da Olist aceita para a nota.
// Os dados fiscais de exemplo são de uma cerveja REAL da loja na Olist (GET /produtos, 2026-12-16).
//   npm run test:nota
// =============================================================================
import {
  corpoContatoVip,
  corpoPedidoVip,
  corpoProdutoVip,
  avisoDeContatoDiferente,
  cpfValido,
  descricaoVip,
  diferencasDoContato,
  idDoContatoExistente,
  mesmoEndereco,
  ehProdutoVip,
  mesmoNome,
  faltaNoEndereco,
  fiscalDoOriginal,
  FISCAL_PADRAO_CERVEJA,
  motivoDoBloqueioDaNota,
  notaNaLista,
  podeEmitirEmLote,
  ESPERA_DA_NOTA_MS,
  skuVip,
  telefoneDoWhatsapp,
  totalDaNota,
} from '../src/features/notas/olist-corpo.ts'

let falhas = 0
const igual = (rotulo, atual, esperado) => {
  const a = JSON.stringify(atual)
  const e = JSON.stringify(esperado)
  if (a === e) console.log(`✓ ${rotulo}`)
  else {
    falhas++
    console.log(`✗ ${rotulo}: esperado ${e}, veio ${a}`)
  }
}
const libera = (rotulo, metodo, caminho, corpo) => igual(rotulo, motivoDoBloqueioDaNota(metodo, caminho, corpo), null)
const barra = (rotulo, metodo, caminho, corpo) => {
  const motivo = motivoDoBloqueioDaNota(metodo, caminho, corpo)
  if (typeof motivo === 'string') console.log(`✓ ${rotulo}: ${motivo}`)
  else {
    falhas++
    console.log(`✗ ${rotulo}: deveria barrar, veio ${JSON.stringify(motivo)}`)
  }
}

// CPF ---------------------------------------------------------------------------------------------
igual('CPF: dígitos verificadores', ['529.982.247-25', '52998224724', '111.111.111-11', '', null, '5299822472'].map(cpfValido), [true, false, false, false, false, false])

// Nomes do produto #VIP --------------------------------------------------------------------------
igual('descrição começa com "#VIP "', descricaoVip('  Cerveja Dogma   American IPA 473ml 6,5% '), '#VIP Cerveja Dogma American IPA 473ml 6,5%')
igual('não repete o #VIP', descricaoVip('#vip Cerveja Dogma'), '#VIP Cerveja Dogma')
igual('descrição cabe em 120 letras', descricaoVip('x'.repeat(200)).length, 120)
igual('SKU: VIP- + SKU da cerveja', skuVip({ id: 'b3f1c2d4-0000-4000-8000-000000000000', sku: '598' }), 'VIP-598')
igual('SKU: sem SKU, o começo do id', skuVip({ id: 'b3f1c2d4-0000-4000-8000-000000000000', sku: null }), 'VIP-B3F1C2D4')
igual('SKU: caracteres estranhos viram hífen', skuVip({ id: 'x', sku: ' HH LAGER/350 ' }), 'VIP-HH-LAGER-350')
igual('SKU novo depois de excluído na Olist', skuVip({ id: 'x', sku: '598' }, 'K2Q9'), 'VIP-598-K2Q9')
igual('é #VIP só sem estoque e não excluído', [
  ehProdutoVip({ descricao: '#VIP Cerveja', sku: 'VIP-598', controlaEstoque: false, situacao: 'A' }),
  ehProdutoVip({ descricao: '#VIP Cerveja', sku: 'VIP-598', controlaEstoque: true, situacao: 'A' }),
  ehProdutoVip({ descricao: 'Cerveja Dogma', sku: '598', controlaEstoque: false, situacao: 'A' }),
  ehProdutoVip({ descricao: '#VIP Cerveja', sku: 'VIP-598', controlaEstoque: false, situacao: 'E' }),
], [true, false, false, false])

// Dados fiscais ----------------------------------------------------------------------------------
const DOGMA = { ncm: '2203.00.00', origem: '0', unidade: 'UN', cest: null, dimensoes: { largura: 7, altura: 16, comprimento: 7, pesoBruto: 0.51 } }
igual('copia os dados fiscais da cerveja original', fiscalDoOriginal(DOGMA), FISCAL_PADRAO_CERVEJA)
igual('importada mantém a origem e o CEST', fiscalDoOriginal({ ...DOGMA, origem: '2', cest: '03.021.00' }), { ...FISCAL_PADRAO_CERVEJA, origem: 2, cest: '03.021.00' })
igual('sem original (cadastrada à mão): padrão de cerveja', fiscalDoOriginal(null), FISCAL_PADRAO_CERVEJA)
igual('NCM vazio no original: padrão', fiscalDoOriginal({ ...DOGMA, ncm: '' }).ncm, '2203.00.00')

// Produto #VIP ------------------------------------------------------------------------------------
const produto = corpoProdutoVip({ sku: 'VIP-598', nome: 'Cerveja Dogma American IPA 473ml 6,5%', preco: 27.5, unidades: 1, fiscal: fiscalDoOriginal(DOGMA) })
igual('produto #VIP não controla estoque', produto.estoque, { controlar: false })
igual('produto #VIP: 500 g por cerveja', produto.dimensoes, { largura: 7, altura: 16, comprimento: 7, pesoLiquido: 0.5, pesoBruto: 0.5 })
igual('kit de 6: 3 kg', corpoProdutoVip({ sku: 'VIP-K', nome: 'Kit', preco: 150, unidades: 6, fiscal: FISCAL_PADRAO_CERVEJA }).dimensoes.pesoBruto, 3)
libera('trava aceita o produto #VIP', 'POST', '/produtos', produto)
barra('trava barra produto sem #VIP', 'POST', '/produtos', { ...produto, descricao: 'Cerveja Dogma American IPA' })
barra('trava barra SKU original', 'POST', '/produtos', { ...produto, sku: '598' })
barra('trava barra produto com estoque', 'POST', '/produtos', { ...produto, estoque: { controlar: true } })
barra('trava barra estoque inicial', 'POST', '/produtos', { ...produto, estoque: { controlar: false, inicial: 10 } })
barra('trava barra kit', 'POST', '/produtos', { ...produto, tipo: 'K' })
barra('trava barra custo no produto', 'POST', '/produtos', { ...produto, precos: { preco: 27.5, precoCusto: 17.5 } })
barra('trava barra campo fora da lista', 'POST', '/produtos', { ...produto, gtin: '736532207050' })

// Cliente -----------------------------------------------------------------------------------------
const endereco = { cep: '04567892', logradouro: 'Rua das Flores', numero: '12', complemento: '', bairro: 'Centro', cidade: 'São Paulo', uf: 'SP' }
const contato = corpoContatoVip({ nome: ' Nina Nota ', cpf: '52998224725', whatsapp: '5511987654321', email: 'nina@x.com' }, endereco)
igual('cliente pessoa física com CPF e celular formatados', [contato.tipoPessoa, contato.cpfCnpj, contato.celular, contato.nome], ['F', '529.982.247-25', '(11) 98765-4321', 'Nina Nota'])
igual('endereço do cliente sem complemento vazio', contato.endereco, { endereco: 'Rua das Flores', numero: '12', bairro: 'Centro', municipio: 'São Paulo', cep: '04567-892', uf: 'SP' })
libera('trava aceita o cliente', 'POST', '/contatos', contato)
barra('trava barra CPF errado', 'POST', '/contatos', { ...contato, cpfCnpj: '529.982.247-24' })
barra('trava barra pessoa jurídica', 'POST', '/contatos', { ...contato, tipoPessoa: 'J' })
barra('trava barra vendedor no cliente', 'POST', '/contatos', { ...contato, vendedor: { id: 1 } })
igual('telefone fixo e número estranho', [telefoneDoWhatsapp('551133334444'), telefoneDoWhatsapp('123')], ['(11) 3333-4444', null])

// Endereço ----------------------------------------------------------------------------------------
igual('mesmo nome: ignora maiúsculas, acentos e espaços', mesmoNome('Nina Nota Dos Testes', '  nina  nota dos testes '), true)
igual('mesmo nome: acento', mesmoNome('Joana Teste', 'Joána TESTE'), true)
igual('outro nome com o mesmo CPF não serve', [mesmoNome('Joana Teste da Silva', 'Nina Nota Dos Testes'), mesmoNome('Nina Nota', 'Nina Nota Dos Testes')], [false, false])
igual('nome vazio nunca bate', [mesmoNome('', ''), mesmoNome(null, null), mesmoNome('  ', ' ')], [false, false, false])

// Contato que já tem o CPF na Olist: só serve com o mesmo nome e endereço; senão para e avisa.
const naOlist = { endereco: 'R. das Flores', numero: ' 12 ', cep: '04567-892' }
igual('mesmo endereço: "R." = "Rua", CEP com traço, espaços', mesmoEndereco(naOlist, endereco), true)
igual('endereço antigo: outro CEP, outro número, outra rua', [
  mesmoEndereco({ ...naOlist, cep: '04567-000' }, endereco),
  mesmoEndereco({ ...naOlist, numero: '120' }, endereco),
  mesmoEndereco({ ...naOlist, endereco: 'Rua das Palmeiras' }, endereco),
], [false, false, false])
igual('contato sem endereço não serve', [mesmoEndereco(null, endereco), mesmoEndereco({}, endereco)], [false, false])
const cli = { nome: 'Nina Nota' }
igual('contato igual: nada difere', diferencasDoContato({ id: 7, nome: 'NINA NOTA', endereco: naOlist }, cli, endereco), [])
igual('contato de outra pessoa', diferencasDoContato({ id: 7, nome: 'Joana Teste', endereco: naOlist }, cli, endereco), ['nome'])
igual('contato com nome e endereço antigos', diferencasDoContato({ id: 7, nome: 'Nina N.', endereco: { ...naOlist, numero: '99' } }, cli, endereco), ['nome', 'endereço'])
const aviso1 = avisoDeContatoDiferente([{ id: 7, nome: 'Joana Teste', endereco: naOlist }], cli, endereco)
igual('aviso de 1 contato: diz qual e o que difere', [aviso1.includes('no contato “Joana Teste” (nº 7: nome diferente)'), aviso1.includes('Nada foi enviado'), aviso1.includes('Tentar de novo')], [true, true, true])
const aviso2 = avisoDeContatoDiferente([{ id: 7, nome: 'Joana Teste', endereco: naOlist }, { id: 8, nome: 'Nina N.', endereco: {} }], cli, endereco)
igual('aviso de 2 contatos', [aviso2.includes('nos contatos “Joana Teste” (nº 7: nome diferente) e “Nina N.” (nº 8: nome e endereço diferentes)'), aviso2.includes('um deles')], [true, true])
igual('aviso nunca mostra CPF', /\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.test(aviso1 + aviso2), false)
igual('id do contato no 409 da Olist', idDoContatoExistente(JSON.stringify({ mensagem: 'x', detalhes: [{ campo: 'cpfCnpj', mensagem: 'já existe' }, { campo: 'idContatoExistente', mensagem: '123456' }] })), 123456)
igual('409 sem id ou corpo estranho', [idDoContatoExistente('{}'), idDoContatoExistente('não é json'), idDoContatoExistente(null)], [null, null, null])
igual('endereço completo', faltaNoEndereco(endereco), [])
igual('endereço sem número, bairro e UF', faltaNoEndereco({ ...endereco, numero: ' ', bairro: null, uf: 'sp' }), ['número', 'bairro', 'UF'])
igual('sem endereço', faltaNoEndereco(null), ['CEP', 'rua', 'número', 'bairro', 'cidade', 'UF'])

// Pedido ------------------------------------------------------------------------------------------
const itens = [{ olistId: 900001, quantidade: 3, valorUnitario: 27.5 }, { olistId: 900002, quantidade: 1, valorUnitario: 36.9 }]
igual('total: itens + frete − desconto, em centavos', totalDaNota(itens, 15, 5.4), 129)
const pedido = corpoPedidoVip({
  idContato: 77,
  numeroCrm: 10020,
  data: '2026-12-16',
  cliente: { nome: 'Nina Nota', cpf: '52998224725', whatsapp: '5511987654321' },
  endereco,
  itens,
  frete: 15,
  desconto: 5.4,
  formaEnvioId: 123,
})
igual('pedido com a ordem de compra do CRM', pedido.numeroOrdemCompra, 'PRM-10020')
igual('itens só com o id do produto #VIP', pedido.itens[0], { produto: { id: 900001 }, quantidade: 3, valorUnitario: 27.5 })
igual('entrega no endereço do pedido', [pedido.enderecoEntrega.enderecoNro, pedido.enderecoEntrega.cep, pedido.enderecoEntrega.cpfCnpj, pedido.enderecoEntrega.fone], ['12', '04567-892', '529.982.247-25', '(11) 98765-4321'])
igual('Olist Envios com frete por conta do remetente', pedido.transportador, { fretePorConta: 'R', formaEnvio: { id: 123 } })
igual('sem a forma de envio, vai sem transportador', 'transportador' in corpoPedidoVip({ ...{ idContato: 77, numeroCrm: 1, data: '2026-12-16', cliente: { nome: 'A', cpf: '52998224725', whatsapp: null }, endereco, itens, frete: 0, desconto: 0 }, formaEnvioId: null }), false)
libera('trava aceita o pedido', 'POST', '/pedidos', pedido)
barra('trava barra pedido sem ordem PRM-', 'POST', '/pedidos', { ...pedido, numeroOrdemCompra: '1129' })
barra('trava barra situação no pedido', 'POST', '/pedidos', { ...pedido, situacao: 1 })
barra('trava barra item sem produto', 'POST', '/pedidos', { ...pedido, itens: [{ quantidade: 1, valorUnitario: 10 }] })
barra('trava barra quantidade quebrada', 'POST', '/pedidos', { ...pedido, itens: [{ produto: { id: 1 }, quantidade: 1.5, valorUnitario: 10 }] })
barra('trava barra pedido sem itens', 'POST', '/pedidos', { ...pedido, itens: [] })

// Nota e demais caminhos -------------------------------------------------------------------------
libera('trava aceita gerar a NF-e do pedido', 'POST', '/pedidos/838094831/gerar-nota-fiscal', { modelo: 55 })
barra('trava barra NFC-e', 'POST', '/pedidos/838094831/gerar-nota-fiscal', { modelo: 65 })
igual('emitir a nota, mudar situação e alterar cadastro ficam com a trava geral (que barra)', [
  motivoDoBloqueioDaNota('POST', '/notas/1/emitir', { enviarEmail: false }),
  motivoDoBloqueioDaNota('PUT', '/pedidos/1/situacao', { situacao: 1 }),
  motivoDoBloqueioDaNota('PUT', '/produtos/1', {}),
  motivoDoBloqueioDaNota('POST', '/estoque/1', { tipo: 'S', quantidade: 1, precoUnitario: 0 }),
  motivoDoBloqueioDaNota('POST', '/expedicao/etiquetas', { idsPedidos: [1] }),
], [undefined, undefined, undefined, undefined, undefined])

// Nota na lista de Pedidos (emissão em lote) --------------------------------------------------------
{
  // CPF fictício válido (gerador), endereço fictício completo.
  const base = {
    canal: 'grupo_vip', status: 'novo', status_pagamento: 'pago', caixa: 'fechada', frete: 'cotado', cpf: '52998224725',
    endereco_entrega: { cep: '01001-000', logradouro: 'Rua Exemplo', numero: '10', bairro: 'Centro', cidade: 'São Paulo', uf: 'SP' },
  }
  const agora = Date.parse('2026-12-17T15:00:00Z')
  const nota = (extra) => ({
    situacao: 'falhou', olist_nota_numero: null, olist_pedido_id: null, erro: null, erro_incerto: false,
    pedida_em: '2026-12-17T14:00:00Z', iniciada_em: null, canceladoNaOlist: false, ...extra,
  })
  igual('lista: VIP pago sem nota fica pronto', notaNaLista(base, null, agora), { tipo: 'pronto' })
  igual('lista: pronto entra no lote', podeEmitirEmLote(notaNaLista(base, null, agora)), true)
  igual('lista: outro canal não entra', notaNaLista({ ...base, canal: 'shopify' }, null, agora), null)
  igual('lista: cancelado não entra', notaNaLista({ ...base, status: 'cancelado' }, null, agora), null)
  igual('lista: não pago não entra', notaNaLista({ ...base, status_pagamento: 'pendente' }, null, agora), null)
  igual('lista: sem CPF bloqueia', notaNaLista({ ...base, cpf: null }, null, agora), { tipo: 'bloqueado', motivo: 'Sem CPF' })
  igual('lista: CPF errado bloqueia', notaNaLista({ ...base, cpf: '12345678900' }, null, agora), { tipo: 'bloqueado', motivo: 'Sem CPF' })
  igual('lista: bloqueado não entra no lote', podeEmitirEmLote(notaNaLista({ ...base, cpf: null }, null, agora)), false)
  igual('lista: caixa aberta bloqueia', notaNaLista({ ...base, caixa: 'aberta' }, null, agora), { tipo: 'bloqueado', motivo: 'Caixa aberta' })
  igual('lista: frete a cotar bloqueia', notaNaLista({ ...base, frete: 'a_cotar' }, null, agora), { tipo: 'bloqueado', motivo: 'Frete a cotar' })
  igual('lista: endereço sem bairro bloqueia', notaNaLista({ ...base, endereco_entrega: { ...base.endereco_entrega, bairro: '' } }, null, agora), { tipo: 'bloqueado', motivo: 'Endereço incompleto' })
  igual('lista: nota emitida = liberado para envio', notaNaLista(base, nota({ situacao: 'nota_gerada', olist_nota_numero: '2238', olist_pedido_id: 1 }), agora), { tipo: 'liberado', numero: '2238' })
  igual('lista: liberado não entra no lote', podeEmitirEmLote(notaNaLista(base, nota({ situacao: 'nota_gerada', olist_pedido_id: 1 }), agora)), false)
  igual('lista: nota cancelada na Olist volta a pronto', notaNaLista(base, nota({ situacao: 'nota_gerada', olist_pedido_id: 1, canceladoNaOlist: true }), agora), { tipo: 'pronto' })
  const recente = new Date(agora - 60_000).toISOString()
  igual('lista: pedida há 1 min = gerando', notaNaLista(base, nota({ situacao: 'pedida', pedida_em: recente }), agora), { tipo: 'gerando' })
  igual('lista: gerando não entra no lote', podeEmitirEmLote(notaNaLista(base, nota({ situacao: 'enviando', pedida_em: recente, iniciada_em: recente }), agora)), false)
  const antiga = new Date(agora - ESPERA_DA_NOTA_MS - 1000).toISOString()
  igual('lista: pedida e esquecida pode tentar de novo', podeEmitirEmLote(notaNaLista(base, nota({ situacao: 'pedida', pedida_em: antiga }), agora)), true)
  igual('lista: enviando parado sem pedido na Olist exige conferência', notaNaLista(base, nota({ situacao: 'enviando', pedida_em: antiga, iniciada_em: antiga }), agora).emLote, false)
  igual('lista: erro incerto não entra no lote', podeEmitirEmLote(notaNaLista(base, nota({ erro: 'sem resposta', erro_incerto: true }), agora)), false)
  igual('lista: erro certo mostra o motivo e entra no lote', notaNaLista(base, nota({ erro: 'CPF já está em outro contato da Olist' }), agora), { tipo: 'erro', erro: 'CPF já está em outro contato da Olist', emLote: true })
  igual('lista: pedido criado sem nota tenta de novo', podeEmitirEmLote(notaNaLista(base, nota({ situacao: 'pedido_criado', olist_pedido_id: 1, erro: 'nota não gerada' }), agora)), true)
}

if (falhas > 0) {
  console.error(`\n✗ ${falhas} verificação(ões) falharam`)
  process.exit(1)
}
console.log('\n✓ Nota do Grupo VIP OK')
