// =============================================================================
// Teste da lista de separação (o que embalar em cada pedido), sem rede nem banco.
//   npm run test:separacao
// =============================================================================
import { detalheDaCerveja, linhasDeSeparacao, unidadesDaSeparacao } from '../src/features/pedidos/separacao.ts'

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

const item = (extra) => ({
  produto_id: 'p1', nome: 'Cerveja Exemplo', descricao: null, quantidade: 1, foto: 'https://exemplo/foto.png',
  cervejaria: 'Cervejaria Exemplo', volume_ml: 473, kit: [], ...extra,
})

const somadas = linhasDeSeparacao([item({ quantidade: 2 }), item({ quantidade: 8 })])
igual('mesma cerveja de duas pré-vendas vira uma linha', somadas.length, 1)
igual('quantidades somadas', somadas[0].quantidade, 10)

const doisCadastros = linhasDeSeparacao([
  item({ produto_id: 'p1', nome: 'Deu Samba na Feira', quantidade: 2, foto: null }),
  item({ produto_id: 'p9', nome: 'Deu  samba na feira ', quantidade: 8 }),
])
igual('mesma cerveja cadastrada duas vezes (nome e volume iguais) vira uma linha', doisCadastros.map((l) => l.quantidade), [10])
igual('a linha juntada fica com a foto que existir', doisCadastros[0].foto, 'https://exemplo/foto.png')
igual('mesmo nome com volume diferente fica separado', linhasDeSeparacao([item({ volume_ml: 350 }), item({ produto_id: 'p2', volume_ml: 473 })]).length, 2)

const ordem = linhasDeSeparacao([
  item({ produto_id: 'p2', nome: 'Zeta IPA' }),
  item({ produto_id: 'p3', nome: 'ártemis Modern IPA' }),
  item({ produto_id: 'p4', nome: 'Bock' }),
])
igual('em ordem de nome (acento e caixa não atrapalham)', ordem.map((l) => l.nome), ['ártemis Modern IPA', 'Bock', 'Zeta IPA'])

igual('quantidade zero fica de fora', linhasDeSeparacao([item({ quantidade: 0 }), item({ produto_id: 'p2', quantidade: -1 })]), [])

const semProduto = linhasDeSeparacao([
  item({ produto_id: null, nome: null, descricao: 'Taça  de brinde', foto: null, cervejaria: null, volume_ml: null }),
  item({ produto_id: null, nome: null, descricao: 'taça de brinde', foto: null, cervejaria: null, volume_ml: null }),
])
igual('item só com texto usa a descrição e soma pelo texto', semProduto.map((l) => [l.nome, l.quantidade, l.foto, l.detalhe]), [['Taça  de brinde', 2, null, null]])
igual('item sem nome nenhum', linhasDeSeparacao([item({ produto_id: null, nome: null, descricao: '  ' })])[0].nome, 'Item sem nome')

igual('detalhe com cervejaria e volume', detalheDaCerveja('EVERBREW', 473), 'EVERBREW · 473 ml')
igual('detalhe só com volume', detalheDaCerveja(null, 350), '350 ml')
igual('detalhe vazio', detalheDaCerveja('  ', 0), null)

const kit = linhasDeSeparacao([item({ nome: 'Kit Degustação', kit: [{ nome: 'Pilsen', quantidade: 2 }] })])
igual('kit leva as cervejas de dentro', kit[0].kit, [{ nome: 'Pilsen', quantidade: 2 }])

igual('total de unidades do pedido', unidadesDaSeparacao(linhasDeSeparacao([item({ quantidade: 3 }), item({ produto_id: 'p2', quantidade: 4 })])), 7)

if (falhas > 0) {
  console.error(`\n✗ ${falhas} verificação(ões) falharam`)
  process.exit(1)
}
console.log('\n✓ Lista de separação OK')
