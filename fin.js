#!/usr/bin/env node
/* Ponte do assessor com o app Financeiro (mesmas regras do app).
   node fin.js                      situação de hoje
   node fin.js "caiu o Zeta Frota"   mostra o que entendeu, SEM gravar
   node fin.js --gravar "80 mercado"  grava
   node fin.js --resto "caiu 1500 do Frota" [--gravar]   recebeu só uma parte; o resto continua a receber
   node fin.js --mudar 'código JS que altera d' [--gravar]   ajuste que a frase não cobre (confere o formato e guarda cópia)
   Pasta de dados: ~/Financeiro (ou a variável FINANCEIRO_DIR, para testes). */
const fs = require('fs'), path = require('path'), os = require('os'), F = require('./logica.js');
const pasta = process.env.FINANCEIRO_DIR || path.join(os.homedir(), 'Financeiro'), arq = path.join(pasta, 'dados.json');
const args = process.argv.slice(2), gravar = args.includes('--gravar'), resto = args.includes('--resto');
const texto = args.filter(a => !a.startsWith('--')).join(' '), hoje = F.isoDe(new Date());
const original = fs.readFileSync(arq, 'utf8'), d = F.conferir(JSON.parse(original)), R = F.reais;

function situacao() {
  const m = F.mesAtual(d, hoje), L = [];
  L.push('HOJE ' + hoje, 'Saldo calculado: ' + R(m.saldo) + ' (último saldo conferido em ' + F.ultimoSaldo(d).data + ')');
  L.push('Fim do mês só com o certo: ' + R(m.fechaSem) + ' | se os projetos previstos caírem: ' + R(m.fechaCom));
  L.push('', 'AVISOS');
  for (const a of F.avisos(d, hoje)) {
    const x = a.ref;
    L.push('- [' + a.nivel + '] ' + (a.tipo === 'conta' ? x.conta.nome + ' ' + R(x.valor) + (x.atrasada ? ' venceu ' : ' vence ') + x.vence
      : a.tipo === 'entrada' ? x.item.nome + ' ' + (x.valor == null ? 'sem valor' : R(x.valor)) + ' era para ' + x.data
      : a.tipo === 'orcamento' ? x.conta.nome + ': gastou ' + R(x.gasto) + ' de ' + R(x.pode) : a.tipo === 'cartao' ? 'Cartão ' + x.cartao.nome + ': usado ' + R(x.usado) + ' do limite de ' + R(x.cartao.limite)
      : 'MEI ' + x.ano + ': cabem ' + R(x.cabe)));
  }
  L.push('', 'A RECEBER'); for (const x of F.aReceber(d, hoje)) L.push('- ' + x.item.nome + ': ' + (x.valor == null ? 'sem valor' : R(x.valor)) + ', ' + (x.data || 'sem data'));
  L.push('', 'CONTAS A PAGAR'); for (const x of F.contasPendentes(d, hoje)) L.push('- ' + x.conta.nome + ': ' + R(x.valor) + ', ' + (x.semDia ? 'sem dia certo' : x.vence) + (x.atrasada ? ' (venceu)' : ''));
  if (F.caixinhas(d).length) L.push('', 'CAIXINHAS (fora do saldo)', ...F.caixinhas(d).map(k => '- ' + k.nome + ': ' + R(F.naCaixinha(k))));
  const g = F.regraPoupar(d); if (g) L.push('', 'REGRA: guardar ' + g.pct + '% de cada entrada na caixinha ' + g.caixinha.nome, ...(F.aGuardar(d).map(x => '- falta guardar ' + R(x.valor) + ' de ' + x.nome)));
  if (F.cartoes(d).length) L.push('', 'CARTÕES');
  for (const k of F.cartoes(d)) if (!k.encerrado) { const x = F.cartao(d, k, hoje); L.push('- ' + k.nome + ': fatura de ' + F.nomeMes(x.fatura.ym) + ' ' + R(x.fatura.valor) + (k.vence ? ', vence ' + x.fatura.vence : ', sem dia de vencimento') + ', livre ' + R(x.livre) + ' de ' + R(k.limite) + '. Dentro: ' + (x.fatura.itens.map(i => i.nome + ' ' + R(i.valor)).join(', ') || 'nada')); }
  L.push('', 'AINDA PODE GASTAR'); for (const o of F.orcamentos(d, F.mesDe(hoje))) L.push('- ' + o.conta.nome + ': ' + R(o.resta) + ' de ' + R(o.pode));
  for (const a of [+hoje.slice(0, 4), +hoje.slice(0, 4) + 1]) { const x = F.mei(d, hoje, a); if (x.limite) L.push('MEI ' + a + ': ' + R(x.total) + ' de ' + R(x.limite) + ', cabem ' + R(x.cabe)); }
  return L.join('\n');
}
function salvar() {
  F.conferir(d);
  if (fs.readFileSync(arq, 'utf8') !== original) throw new Error('O arquivo mudou enquanto eu gravava. Rode de novo.');
  const copias = path.join(pasta, 'copias'); fs.mkdirSync(copias, { recursive: true, mode: 0o700 });
  const copia = path.join(copias, 'dados-' + hoje + '.json'); if (!fs.existsSync(copia)) fs.writeFileSync(copia, original, { mode: 0o600 });
  const tmp = arq + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(d, null, 1), { mode: 0o600 }); fs.renameSync(tmp, arq);
}

if (args.includes('--mudar')) {
  new Function('d', 'F', 'hoje', texto)(d, F, hoje); F.conferir(d);
  if (gravar) salvar();
  console.log((gravar ? 'GRAVADO' : 'TESTE, não gravei') + '. Saldo: ' + R(F.saldoAtual(d, hoje)));
} else if (!texto) console.log(situacao());
else {
  const a = F.interpretar(texto, d, hoje);
  if (a.acao === 'falta') { console.log('FALTA: ' + a.mensagem); process.exit(2); }
  if (a.acao === 'escolher') { console.log('QUAL DELES? ' + a.opcoes.map(o => (o.item || o.conta || o).nome).join(' | ')); process.exit(2); }
  if (a.acao === 'receber') { a.resto = resto; if (!resto && a.alvo.tipo === 'projeto' && a.alvo.valor > a.valor) console.log('ATENÇÃO: combinado era ' + R(a.alvo.valor) + '. Se o resto ainda vem, use --resto.'); }
  if (a.qualCartao) { console.log('QUAL CARTÃO? ' + a.qualCartao.map(k => k.nome).join(' | ')); process.exit(2); }
  const frase = F.aplicar(d, a);
  console.log((gravar ? 'GRAVADO: ' : 'ENTENDI (não gravei): ') + frase + (a.data ? ' em ' + a.data : ''));
  if (gravar) { salvar(); console.log('Saldo agora: ' + R(F.saldoAtual(d, hoje))); }
}
