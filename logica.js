/* Contas do app Financeiro. Sem tela e sem arquivo: só recebe os dados e devolve números.
   Meses são "AAAA-MM" e datas "AAAA-MM-DD". */
(function (raiz) {
  'use strict';

  // ---------- datas e dinheiro ----------
  const mesDe = iso => iso.slice(0, 7);
  const dois = n => String(n).padStart(2, '0');
  const isoDe = dt => dt.getFullYear() + '-' + dois(dt.getMonth() + 1) + '-' + dois(dt.getDate());
  const somaMes = (ym, n) => {
    const [a, m] = ym.split('-').map(Number);
    const t = a * 12 + (m - 1) + n;
    return Math.floor(t / 12) + '-' + dois((t % 12) + 1);
  };
  const diasNoMes = ym => { const [a, m] = ym.split('-').map(Number); return new Date(a, m, 0).getDate(); };
  const dataNoMes = (ym, dia) => ym + '-' + dois(Math.min(dia || 31, diasNoMes(ym)));
  const somaDias = (iso, n) => { const [a, m, d] = iso.split('-').map(Number); return isoDe(new Date(a, m - 1, d + n)); };
  const cent = v => Math.round((v || 0) * 100) / 100;
  const soma = (lista, f) => cent(lista.reduce((t, x) => t + (f(x) || 0), 0));
  const reais = (v, centavos) => {
    const s = Math.abs(v).toLocaleString('pt-BR', centavos === false
      ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (cent(v) < 0 ? '−' : '') + 'R$ ' + s;
  };
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const nomeMes = (ym, comAno) => MESES[+ym.slice(5) - 1] + (comAno ? ' de ' + ym.slice(0, 4) : '');

  // ---------- regras ----------
  const ativa = (c, ym) => (!c.inicio || c.inicio <= ym) && (!c.fim || c.fim >= ym);
  const mesesAte = (d, item, fim) => {
    let ym = item.inicio && item.inicio > d.comeco ? item.inicio : d.comeco; const r = [];
    for (; ym <= fim; ym = somaMes(ym, 1)) if (ativa(item, ym)) r.push(ym);
    return r;
  };
  const gastoNoOrcamento = (d, contaId, ym) => soma(d.gastos.filter(g => g.orcamento === contaId && mesDe(g.data) === ym), g => g.valor);

  // ---------- caixinhas ----------
  // Guardar tira do saldo da conta; tirar devolve. "Acerto" só corrige o valor da caixinha (começo, rendimento).
  const caixinhas = d => d.caixinhas || [];
  const naCaixinha = k => soma(k.movs, m => m.valor);
  const guardado = d => soma(caixinhas(d), naCaixinha);
  const movsDaConta = d => caixinhas(d).flatMap(k => k.movs.filter(m => m.tipo !== 'acerto'));

  // ---------- guardar uma parte do que cai ----------
  // d.poupar = { pct, caixinha, desde, pulados: [] }. Vale para o que foi lançado depois de `desde`.
  // Um movimento "guardar" leva em `de` as entradas que ele cobre; "pular" guarda a entrada em `pulados`.
  function regraPoupar(d) { const p = d.poupar, k = p && p.pct > 0 && caixinhas(d).find(i => i.id === p.caixinha); return k ? { pct: p.pct, desde: p.desde, pulados: p.pulados || [], caixinha: k } : null; }
  function aGuardar(d) {
    const g = regraPoupar(d); if (!g) return [];
    const cobertas = new Set([...g.pulados, ...caixinhas(d).flatMap(k => k.movs.flatMap(m => m.de || []))]);
    return recebidos(d).filter(x => x.em && x.em > g.desde && x.valor > 0).map(x => ({ chave: x.item.id + '|' + (x.ym || ''), nome: x.item.nome, data: x.data, recebeu: x.valor, valor: cent(x.valor * g.pct / 100) })).filter(x => x.valor > 0 && !cobertas.has(x.chave)).reverse();
  }
  // Quais entradas um valor guardado cobre: a que bate certinho, ou as mais antigas que couberem.
  function cobre(d, valor) {
    const l = aGuardar(d), igual = l.find(x => x.valor === valor); if (igual) return [igual.chave];
    const r = []; let sobra = valor; for (const x of l) { if (x.valor > sobra) break; r.push(x.chave); sobra = cent(sobra - x.valor); } return r;
  }
  const lembrete = (d, antes) => { const g = regraPoupar(d), novos = aGuardar(d).filter(x => !antes.includes(x.chave)); return novos.length ? '. Guarde ' + reais(soma(novos, x => x.valor)) + ' na caixinha ' + g.caixinha.nome + ' (' + String(g.pct).replace('.', ',') + '%)' : ''; };

  // ---------- cartões ----------
  // Fatura "AAAA-MM" é a que vence naquele mês. O que está no cartão só sai da conta quando a fatura é paga.
  const cartoes = d => d.cartoes || [];
  const quitada = (d, c, ym) => !!c.pagos[ym] || cartoes(d).some(k => k.pagos[ym] && (k.pagos[ym].itens || []).includes(c.id));
  function fechamento(k, ym) {
    if (k.fecha) return dataNoMes(k.vence && k.fecha >= k.vence ? somaMes(ym, -1) : ym, k.fecha);
    return k.vence ? somaDias(dataNoMes(ym, k.vence), -7) : null; // sem o dia informado, usa 7 dias antes do vencimento
  }
  // Em qual fatura cai uma compra feita nesta data.
  function faturaDe(k, data) {
    let ym = mesDe(data);
    for (let i = 0; i < 36; i++, ym = somaMes(ym, 1)) { const f = fechamento(k, ym); if (!k.pagos[ym] && (!f || data < f)) break; }
    return ym;
  }
  function itensFatura(d, k, ym) {
    return [...d.contas.filter(c => c.cartao === k.id && ativa(c, ym) && !quitada(d, c, ym)).map(c => ({ tipo: 'conta', ref: c, nome: c.nome, valor: c.valor })),
      ...d.gastos.filter(g => g.cartao === k.id && g.fatura === ym).map(g => ({ tipo: 'gasto', ref: g, nome: g.descricao, data: g.data, valor: g.valor }))];
  }
  function fatura(d, k, ym, hoje) {
    const itens = itensFatura(d, k, ym), vence = dataNoMes(ym, k.vence);
    return { conta: { id: k.id, nome: 'Fatura ' + k.nome }, fatura: true, cartao: k, ym, itens, vence, valor: soma(itens, i => i.valor), atrasada: vence < hoje, semDia: !k.vence };
  }
  // Situação do cartão: faturas a pagar e quanto do limite está preso (parcelas futuras também prendem limite).
  function cartao(d, k, hoje) {
    const abertas = []; for (const ym of mesesAte(d, k, mesDe(hoje))) if (!k.pagos[ym]) { const f = fatura(d, k, ym, hoje); if (f.itens.length) abertas.push(f); }
    let proxima = abertas[0] || fatura(d, k, faturaDe(k, hoje), hoje);
    if (!proxima.itens.length) { const seguinte = fatura(d, k, somaMes(proxima.ym, 1), hoje); if (seguinte.itens.length) proxima = seguinte; }
    const ult = abertas.length ? abertas[abertas.length - 1].ym : proxima.ym;
    let usado = abertas.length ? soma(abertas, f => f.valor) : proxima.valor;
    usado += soma(d.gastos.filter(g => g.cartao === k.id && g.fatura > ult), g => g.valor);
    for (const c of d.contas) if (c.cartao === k.id && c.fim) for (let ym = c.inicio > ult ? c.inicio : somaMes(ult, 1); ym <= c.fim; ym = somaMes(ym, 1)) if (!quitada(d, c, ym)) usado += c.valor;
    usado = cent(usado);
    return { cartao: k, fatura: proxima, usado, livre: cent(k.limite - usado), parte: k.limite ? usado / k.limite : 0 };
  }

  // Contas de data certa ainda não pagas, do começo do controle até o mês pedido. Conta no cartão entra pela fatura.
  function contasPendentes(d, hoje, ate) {
    const r = [];
    for (const k of cartoes(d)) for (const ym of mesesAte(d, k, ate || mesDe(hoje)))
      if (!k.pagos[ym]) { const f = fatura(d, k, ym, hoje); if (f.itens.length) r.push(f); }
    for (const c of d.contas) if (!c.estimativa && !c.cartao) for (const ym of mesesAte(d, c, ate || mesDe(hoje)))
      if (!quitada(d, c, ym)) { const vence = dataNoMes(ym, c.dia); r.push({ conta: c, ym, vence, valor: c.valor, atrasada: vence < hoje, semDia: !c.dia }); }
    return r.sort((a, b) => a.vence < b.vence ? -1 : 1);
  }
  function orcamentos(d, ym) {
    return d.contas.filter(c => c.estimativa && ativa(c, ym)).map(c => {
      const gasto = gastoNoOrcamento(d, c.id, ym);
      return { conta: c, pode: c.valor, gasto, resta: cent(c.valor - gasto), situacao: gasto > c.valor ? 'passou' : gasto > 0 && gasto >= 0.8 * c.valor ? 'quase' : 'dentro' };
    });
  }
  // Fixos e projetos que ainda não caíram. Projeto sem data fica com data null.
  function aReceber(d, hoje, ate) {
    const r = [];
    for (const f of d.fixos) for (const ym of mesesAte(d, f, ate || mesDe(hoje)))
      if (!f.recebidos[ym]) { const data = dataNoMes(ym, f.dia); r.push({ tipo: 'fixo', item: f, ym, data, valor: f.valor, atrasada: data < hoje }); }
    for (const p of d.projetos) if (!p.recebido) r.push({ tipo: 'projeto', item: p, data: p.previsto || null, valor: p.valor, atrasada: !!p.previsto && p.previsto < hoje });
    return r.sort((a, b) => (a.data || '9') < (b.data || '9') ? -1 : 1);
  }
  function recebidos(d) {
    const r = [];
    for (const f of d.fixos) for (const ym in f.recebidos) r.push({ tipo: 'fixo', item: f, ym, ...f.recebidos[ym] });
    for (const p of d.projetos) if (p.recebido) r.push({ tipo: 'projeto', item: p, data: p.recebido, valor: p.valor, em: p.recebidoEm });
    return r.sort((a, b) => a.data < b.data ? 1 : -1);
  }
  function pagamentos(d) {
    const r = [];
    for (const c of d.contas) for (const ym in c.pagos) r.push({ conta: c, ym, ...c.pagos[ym] });
    for (const k of cartoes(d)) for (const ym in k.pagos) r.push({ conta: { id: k.id, nome: 'Fatura ' + k.nome, categoria: 'Cartão' }, fatura: true, cartao: k, ym, ...k.pagos[ym] });
    return r;
  }
  const ultimoSaldo = d => d.saldos.reduce((u, s) => !u || s.data > u.data || (s.data === u.data && s.em > u.em) ? s : u, null);

  // Saldo = último saldo conferido + o que entrou depois dele - o que saiu depois dele.
  function saldoAtual(d, hoje) {
    const s = ultimoSaldo(d) || { data: '0000-00-00', em: '', valor: 0 };
    const depois = x => x.data <= hoje && (x.data > s.data || (x.data === s.data && (x.em || '') > (s.em || '')));
    return cent(s.valor + soma(recebidos(d).filter(depois), x => x.valor)
      - soma(pagamentos(d).filter(depois), x => x.valor) - soma(d.gastos.filter(g => !g.cartao && depois(g)), x => x.valor) - soma(movsDaConta(d).filter(depois), x => x.valor));
  }

  function mesAtual(d, hoje) {
    const ym = mesDe(hoje), fim = dataNoMes(ym, 31), saldo = saldoAtual(d, hoje);
    const vem = aReceber(d, hoje).filter(x => x.data && x.data <= fim);
    const faltaFixo = soma(vem.filter(x => x.tipo === 'fixo'), x => x.valor);
    const faltaProjeto = soma(vem.filter(x => x.tipo === 'projeto'), x => x.valor);
    const faltaContas = soma(contasPendentes(d, hoje), x => x.valor);
    const faltaOrcamento = soma(orcamentos(d, ym), o => Math.max(0, o.resta));
    const gastosFuturos = soma(d.gastos.filter(g => !g.cartao && g.data > hoje && mesDe(g.data) === ym), g => g.valor);
    const faltaSair = cent(faltaContas + faltaOrcamento + gastosFuturos);
    return {
      ym, saldo, faltaFixo, faltaProjeto, faltaContas, faltaOrcamento, faltaSair,
      entrou: soma(recebidos(d).filter(x => mesDe(x.data) === ym), x => x.valor),
      saiu: cent(soma(pagamentos(d).filter(x => mesDe(x.data) === ym), x => x.valor) + soma(d.gastos.filter(g => !g.cartao && mesDe(g.data) === ym && g.data <= hoje), g => g.valor)),
      fechaSem: cent(saldo + faltaFixo - faltaSair), fechaCom: cent(saldo + faltaFixo + faltaProjeto - faltaSair)
    };
  }

  function projecao(d, hoje, meses) {
    const m = mesAtual(d, hoje), r = [{ ym: m.ym, entra: cent(m.faltaFixo + m.faltaProjeto), sai: m.faltaSair, acumulado: m.fechaCom, certo: m.fechaSem }];
    for (let i = 1; i < (meses || 13); i++) {
      const ym = somaMes(m.ym, i), ant = r[i - 1];
      const fixo = soma(d.fixos.filter(f => ativa(f, ym) && !f.recebidos[ym]), f => f.valor);
      const projeto = soma(d.projetos.filter(p => !p.recebido && p.previsto && mesDe(p.previsto) === ym), p => p.valor);
      const sai = cent(soma(d.contas.filter(c => !c.cartao && ativa(c, ym) && !quitada(d, c, ym)), c => c.valor) + soma(cartoes(d).filter(k => !k.pagos[ym]), k => fatura(d, k, ym, hoje).valor) + soma(d.gastos.filter(g => !g.cartao && mesDe(g.data) === ym), g => g.valor));
      r.push({ ym, entra: cent(fixo + projeto), sai, acumulado: cent(ant.acumulado + fixo + projeto - sai), certo: cent(ant.certo + fixo - sai) });
    }
    return r;
  }

  // Um mês inteiro: o que já aconteceu (feito) e, no mês atual e nos próximos, o que está previsto.
  function mesInteiro(d, ym, hoje) {
    const agora = mesDe(hoje), quando = ym < agora ? 'passado' : ym === agora ? 'atual' : 'futuro', fim = dataNoMes(ym, 31), no = x => mesDe(x.data) === ym;
    const entradas = recebidos(d).filter(no).map(x => ({ nome: x.item.nome, data: x.data, valor: x.valor, feito: true }));
    const saidas = [...pagamentos(d).filter(no).map(x => ({ nome: x.conta.nome, categoria: x.conta.categoria, data: x.data, valor: x.valor, feito: true })),
      ...d.gastos.filter(g => !g.cartao && no(g)).map(g => ({ nome: g.descricao, categoria: g.categoria, data: g.data, valor: g.valor, feito: g.data <= hoje }))];
    if (quando !== 'passado') {
      aReceber(d, hoje, ym).filter(x => x.data && (quando === 'atual' ? x.data <= fim : mesDe(x.data) === ym)).forEach(x => entradas.push({ nome: x.item.nome, data: x.data, valor: x.valor, feito: false, projeto: x.tipo === 'projeto' }));
      contasPendentes(d, hoje, ym).filter(x => quando === 'atual' || x.ym === ym).forEach(x => saidas.push({ nome: x.conta.nome, categoria: x.conta.categoria || 'Cartão', data: x.semDia ? null : x.vence, valor: x.valor, feito: false }));
      orcamentos(d, ym).forEach(o => { if (o.resta > 0) saidas.push({ nome: o.conta.nome, categoria: o.conta.categoria, data: null, valor: o.resta, feito: false, estimativa: true }); });
    }
    const ordem = (a, b) => a.feito !== b.feito ? (a.feito ? 1 : -1) : (a.data || '9') === (b.data || '9') ? 0 : ((a.data || '9') < (b.data || '9') ? -1 : 1) * (a.feito ? -1 : 1);
    const tot = (l, f) => soma(l.filter(x => x.feito === f), x => x.valor || 0), entrou = tot(entradas, true), saiu = tot(saidas, true), vaiEntrar = tot(entradas, false), vaiSair = tot(saidas, false);
    const cats = {}; for (const x of saidas) if (x.feito || quando === 'futuro') cats[x.categoria || 'Outros'] = cent((cats[x.categoria || 'Outros'] || 0) + x.valor);
    const conferidos = d.saldos.filter(s => s.data <= fim), p = quando === 'futuro' ? projecao(d, hoje, 60).find(x => x.ym === ym) : null;
    return { ym, quando, entradas: entradas.sort(ordem), saidas: saidas.sort(ordem), entrou, saiu, vaiEntrar, vaiSair,
      resultado: quando === 'futuro' ? cent(vaiEntrar - vaiSair) : cent(entrou - saiu), categorias: Object.entries(cats).map(([nome, valor]) => ({ nome, valor })).sort((a, b) => b.valor - a.valor),
      guardou: soma(movsDaConta(d).filter(no), m => m.valor), cartao: soma(d.gastos.filter(g => g.cartao && no(g)), g => g.valor),
      terminou: quando === 'passado' && conferidos.length ? saldoAtual({ ...d, saldos: conferidos }, fim) : null, projecao: p || null };
  }

  // ---------- despesa fixa ou não ----------
  // Conta é fixa, a não ser que tenha `variavel` (guarda o término de antes, para poder voltar).
  // Gasto fixo leva em `fixa` o id da conta que segue nos próximos meses, ou true quando já sai de uma estimativa, que se repete sozinha.
  const gastoFixo = (d, g) => g.fixa === true || !!g.fixa && d.contas.some(c => c.id === g.fixa);
  const contaParecida = (d, g) => { const r = casar(g.descricao, d.contas.filter(c => !c.estimativa && !c.variavel && ativa(c, somaMes(mesDe(g.data), 1))), c => c.nome); return r.length === 1 ? r[0] : null; };
  function marcarFixa(d, id, hoje, o) {
    const g = d.gastos.find(x => x.id === id); o = o || {};
    if (g.orcamento) { g.fixa = true; return g.descricao + ': fixa, já conta na estimativa do mês'; }
    if (o.conta) { g.fixa = o.conta; return g.descricao + ': fixa, é a conta ' + d.contas.find(c => c.id === o.conta).nome; }
    const prox = somaMes(g.cartao ? g.fatura : mesDe(g.data), 1), inicio = prox > mesDe(hoje) ? prox : mesDe(hoje), valor = o.valor == null ? g.valor : o.valor;
    const c = { id: novoId('c'), nome: g.descricao, tipo: g.tipo, categoria: g.categoria || 'Outros', valor, dia: 'dia' in o ? o.dia : g.cartao ? null : +g.data.slice(8), estimativa: false, inicio, fim: null, pagos: {}, deGasto: g.id, ...(g.cartao ? { cartao: g.cartao } : {}) };
    d.contas.push(c); g.fixa = c.id;
    return g.descricao + ': fixa, ' + reais(valor) + ' todo mês a partir de ' + nomeMes(inicio);
  }
  function desmarcarFixa(d, id, hoje) {
    const g = d.gastos.find(x => x.id === id), c = d.contas.find(x => x.id === g.fixa && x.deGasto === g.id);
    if (c) { const ult = mesesAte(d, c, mesDe(hoje)).filter(ym => quitada(d, c, ym)).pop(); if (ult) c.fim = ult; else d.contas = d.contas.filter(x => x !== c); }
    delete g.fixa; return g.descricao + ': não é fixa';
  }
  function alternarConta(d, id, ym) {
    const c = d.contas.find(x => x.id === id);
    if (c.variavel) { c.fim = c.variavel.fim; delete c.variavel; return c.nome + ': fixa, todo mês'; }
    c.variavel = { fim: c.fim || null }; c.fim = [ym, ...Object.keys(c.pagos)].sort().pop(); return c.nome + ': não é fixa, só até ' + nomeMes(c.fim);
  }
  // Todas as despesas de um mês, uma por linha. Compra no cartão aparece no dia da compra, e a fatura só mostra o que não foi detalhado.
  function despesas(d, ym, hoje) {
    const l = [], nomeK = id => (cartoes(d).find(k => k.id === id) || {}).nome;
    for (const c of d.contas) if (!c.estimativa && (ativa(c, ym) || c.pagos[ym])) {
      const p = c.pagos[ym], k = !p && cartoes(d).find(i => i.pagos[ym] && (i.pagos[ym].itens || []).includes(c.id)), feito = !!p || !!k, vence = c.dia && !c.cartao ? dataNoMes(ym, c.dia) : null;
      l.push({ tipo: 'conta', ref: c, nome: c.nome, categoria: c.categoria, valor: p ? p.valor : c.valor, data: p ? p.data : k ? k.pagos[ym].data : vence, feito, atrasada: !feito && !!vence && vence < hoje, fixa: !c.variavel, parcela: c.categoria === 'Parcelas' && c.fim, cartao: k ? k.nome : !p && nomeK(c.cartao) || null });
    }
    for (const g of d.gastos) if (mesDe(g.data) === ym) { const k = g.cartao && cartoes(d).find(i => i.id === g.cartao); l.push({ tipo: 'gasto', ref: g, nome: g.descricao, categoria: g.categoria, valor: g.valor, data: g.data, feito: !k || !!k.pagos[g.fatura], fixa: gastoFixo(d, g), cartao: k ? k.nome : null }); }
    for (const k of cartoes(d)) if (k.pagos[ym]) {
      const p = k.pagos[ym], resto = cent(p.valor - soma(d.contas.filter(c => (p.itens || []).includes(c.id)), c => c.valor) - soma(d.gastos.filter(g => g.cartao === k.id && g.fatura === ym), g => g.valor));
      if (resto > 0) l.push({ tipo: 'fatura', ref: k, nome: 'Fatura ' + k.nome + ', outras compras', categoria: 'Cartão', valor: resto, data: p.data, feito: true, fixa: false, cartao: k.nome });
    }
    // Nos próximos meses, as estimativas entram como previsão, e as compras já feitas no cartão ficam à parte (são do mês da compra).
    const futuro = ym > mesDe(hoje), naFatura = futuro ? soma(d.gastos.filter(g => g.cartao && g.fatura === ym && mesDe(g.data) !== ym), g => g.valor) : 0;
    if (futuro) orcamentos(d, ym).forEach(o => { if (o.resta > 0) l.push({ tipo: 'estimativa', ref: o.conta, nome: o.conta.nome, categoria: o.conta.categoria, valor: o.resta, data: null, feito: false, fixa: false, cartao: null }); });
    l.sort((a, b) => futuro && (a.tipo === 'estimativa') !== (b.tipo === 'estimativa') ? (a.tipo === 'estimativa' ? 1 : -1) : futuro && a.data !== b.data ? ((a.data || '9') < (b.data || '9') ? -1 : 1) : (a.data || '0') === (b.data || '0') ? ((a.ref.em || '') < (b.ref.em || '') ? 1 : -1) : (a.data || '0') < (b.data || '0') ? 1 : -1);
    const tot = f => soma(l.filter(f), x => x.valor);
    return { lista: l, futuro, naFatura, total: tot(() => true), fixas: tot(x => x.fixa), variaveis: tot(x => !x.fixa), falta: tot(x => !x.feito) };
  }

  function mei(d, hoje, ano) {
    ano = String(ano);
    const jaEmitido = (d.mei.jaEmitido || {})[ano] || 0;
    const recebido = soma(recebidos(d).filter(x => x.item.mei && x.data.slice(0, 4) === ano), x => x.valor);
    const vem = soma(aReceber(d, hoje, ano + '-12').filter(x => x.item.mei && x.data && x.data.slice(0, 4) === ano), x => x.valor);
    const limite = d.mei.limites[ano] || null, total = cent(jaEmitido + recebido + vem);
    return { ano, limite, jaEmitido, recebido, vem, total, cabe: limite === null ? null : cent(limite - total), parte: limite ? total / limite : null };
  }

  function compra(d, hoje, valor, parcelas) {
    const m = mesAtual(d, hoje), reserva = d.reserva || 0, gastoMes = soma(d.contas.filter(c => ativa(c, m.ym)), c => c.valor);
    if (!parcelas || parcelas < 2) {
      const sobra = cent(m.fechaSem - reserva - valor), sobraCom = cent(m.fechaCom - reserva - valor);
      const veredito = sobra >= 0.1 * gastoMes ? 'da' : sobra >= 0 ? 'aperta' : sobraCom >= 0 ? 'espera' : 'nao';
      return { veredito, sobra, sobraCom, parcela: valor, parcelas: 1 };
    }
    const parcela = cent(valor / parcelas);
    const linha = projecao(d, hoje, parcelas + 1).slice(1).map((x, i) => ({ ym: x.ym, certo: cent(x.certo - reserva - parcela * (i + 1)), com: cent(x.acumulado - reserva - parcela * (i + 1)) }));
    const pior = linha.reduce((a, b) => b.certo < a.certo ? b : a), piorCom = linha.reduce((a, b) => b.com < a.com ? b : a);
    const furo = linha.find(x => x.certo < 0), furoCom = linha.find(x => x.com < 0);
    const veredito = pior.certo >= 0.1 * gastoMes ? 'da' : pior.certo >= 0 ? 'aperta' : piorCom.com >= 0 ? 'espera' : 'nao';
    return { veredito, sobra: pior.certo, sobraCom: piorCom.com, parcela, parcelas, furo: furo && furo.ym, furoCom: furoCom && furoCom.ym };
  }

  function avisos(d, hoje) {
    const r = [], limite = somaDias(hoje, 7);
    for (const p of contasPendentes(d, hoje, mesDe(limite))) {
      if (p.semDia) continue;
      if (p.atrasada) r.push({ nivel: 'ruim', tipo: 'conta', ref: p });
      else if (p.vence <= limite) r.push({ nivel: 'atencao', tipo: 'conta', ref: p });
    }
    for (const e of aReceber(d, hoje)) if (e.atrasada) r.push({ nivel: 'ruim', tipo: 'entrada', ref: e });
    for (const o of orcamentos(d, mesDe(hoje))) if (o.situacao !== 'dentro') r.push({ nivel: o.situacao === 'passou' ? 'ruim' : 'atencao', tipo: 'orcamento', ref: o });
    for (const k of cartoes(d)) if (!k.encerrado) { const x = cartao(d, k, hoje); if (x.parte >= 0.9) r.push({ nivel: x.livre < 0 ? 'ruim' : 'atencao', tipo: 'cartao', ref: x }); }
    const ano = +hoje.slice(0, 4);
    for (const a of [ano, ano + 1]) { const x = mei(d, hoje, a); if (x.parte !== null && x.parte >= 0.9) r.push({ nivel: x.cabe < 0 ? 'ruim' : 'atencao', tipo: 'mei', ref: x }); }
    return r.sort((a, b) => (a.nivel === 'ruim' ? 0 : 1) - (b.nivel === 'ruim' ? 0 : 1));
  }

  // ---------- entender o que ele escreve ----------
  const limpa = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const VAZIAS = new Set('o a os as de da do das dos em no na nos nas com e um uma meu minha pra para pro por que eu ja foi hoje ontem anteontem dia reais real conta valor projeto freela novo nova caiu recebi entrou pagaram pagou paguei quitei gastei comprei fechei tenho saldo estimativa media'.split(' '));
  const palavras = s => limpa(s).replace(/[^a-z0-9]+/g, ' ').split(' ').filter(p => p.length > 1 && !VAZIAS.has(p));
  const CATEGORIAS = [
    ['Saúde', 'Pessoal', /farmacia|remedio|medic|dentista|consulta|exame|psico|terapia/],
    ['Comida fora', 'Pessoal', /ifood|restaurante|almoco|jantar|lanche|padaria|cafe|pizza|bar\b|cerveja|hamburg/],
    ['Transporte', 'Pessoal', /gasolina|combustivel|onibus|metro|estacionamento|pedagio|passagem/],
    ['Lazer', 'Pessoal', /cinema|show|festa|viagem|jogo|streaming/],
    ['Equipamento', 'MEI', /\bssd\b|\bhd\b|lente|camera|cabo|tripe|cartao sd|microfone|monitor|teclado|mouse/],
    ['Softwares e assinaturas', 'MEI', /assinatura|plugin|adobe|software|dominio/],
    ['Mercado', 'Pessoal', /mercado|feira|hortifruti|acougue/]
  ];
  const ORCAMENTO = [[/mercado|feira|hortifruti|acougue/, /mercado/], [/uber|\b99\b|taxi|corrida/, /uber/], [/gato|racao|areia|petshop|pet shop/, /gatos/], [/consumo/, /consumo/]];

  function casar(texto, lista, nome) {
    const alvo = palavras(texto); let melhor = 0, r = [];
    for (const x of lista) {
      const n = new Set(palavras(nome(x))), p = alvo.filter(a => n.has(a)).length;
      if (p && p > melhor) { melhor = p; r = [x]; } else if (p && p === melhor) r.push(x);
    }
    return r;
  }

  function interpretar(texto, d, hoje) {
    let t = ' ' + limpa(texto).trim() + ' ', data = null, futuro = null, m;
    if (!t.trim()) return null;
    if ((m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
      const dia = +m[1], mes = +m[2], a = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : hoje.slice(0, 4);
      if (mes >= 1 && mes <= 12 && dia >= 1 && dia <= diasNoMes(a + '-' + dois(mes))) {
        data = futuro = a + '-' + dois(mes) + '-' + dois(dia);
        if (!m[3]) { if (data > hoje) data = (+a - 1) + data.slice(4); if (futuro < hoje) futuro = (+a + 1) + futuro.slice(4); }
      }
      t = t.replace(m[0], ' ');
    } else if ((m = t.match(/\bdia (\d{1,2})\b/)) && +m[1] >= 1 && +m[1] <= 31) {
      data = dataNoMes(mesDe(hoje), +m[1]); futuro = data;
      if (data > hoje) data = dataNoMes(somaMes(mesDe(hoje), -1), +m[1]);
      if (futuro < hoje) futuro = dataNoMes(somaMes(mesDe(hoje), 1), +m[1]);
      t = t.replace(m[0], ' ');
    } else if (/\banteontem\b/.test(t)) data = somaDias(hoje, -2);
    else if (/\bontem\b/.test(t)) data = somaDias(hoje, -1);
    let parcelas = 0, porParcela = false;
    if ((m = t.match(/\b(\d{1,2}) ?x( de)?\b/)) || (m = t.match(/\b(\d{1,2}) (?:vezes|parcelas)( de)?\b/))) { parcelas = +m[1]; porParcela = !!m[2]; t = t.replace(m[0], ' '); }
    let valor = null, resto = t;
    if ((m = t.match(/(?:r\$ ?)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?) ?(mil\b|k\b)?/))) {
      let n = m[1]; n = /,/.test(n) ? n.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(n) ? n.replace(/\./g, '') : n;
      valor = cent(parseFloat(n) * (m[2] ? 1000 : 1)); resto = t.replace(m[0], ' ');
      if (!valor) valor = null;
    }
    const dia = data || hoje;
    const naoFixo = /\bnao (e )?fix[oa]\b/.test(t), ditoFixo = naoFixo || /\b(fix[oa]|mensal|todo mes|todos os meses)\b/.test(t);
    const nomeLivre = semFixo => {
      const original = (semFixo ? texto.replace(/(n[ãa]o\s+([ée]\s+)?)?\bfix[oa]\b|\bmensal\b|\btodo\s+m[êe]s\b|\btodos\s+os\s+meses\b/gi, ' ') : texto).replace(/(?:R\$ ?)?\d[\d.,/]*( ?(mil|k|x|vezes|parcelas)\b)?( de\b)?/gi, ' ').split(/\s+/)
        .filter(p => p && !['gastei', 'paguei', 'comprei', 'recebi', 'caiu', 'entrou', 'fechei', 'reais', 'hoje', 'ontem', 'anteontem', 'dia', 'pagaram', ...(noCartao ? ['cartao', 'credito', ...vivos.flatMap(k => palavras(k.nome))] : [])].includes(limpa(p)));
      while (original.length && ['o', 'a', 'os', 'as', 'de', 'da', 'do', 'em', 'no', 'na', 'com', 'um', 'uma', 'por', 'projeto', 'freela'].includes(limpa(original[0]))) original.shift();
      while (original.length && ['de', 'da', 'do', 'em', 'no', 'na', 'com', 'por', 'pra', 'para', 'e'].includes(limpa(original[original.length - 1]))) original.pop();
      const s = original.join(' ').trim(); return s ? s[0].toUpperCase() + s.slice(1) : '';
    };

    if (/\b(guardei|separei|poupei)\b/.test(t) && regraPoupar(d) && /(\d ?%|por cento|\bminha parte\b)/.test(bruto(texto))) {
      const g = regraPoupar(d), v = soma(aGuardar(d), x => x.valor);
      return v ? { acao: 'caixinha', tipo: 'guardar', valor: cent(v), data: dia, caixinha: g.caixinha } : { acao: 'falta', mensagem: 'Não há nada para guardar agora.' };
    }
    if (/\bcaixinhas?\b/.test(t) || /\b(guardei|separei|poupei|resgatei)\b/.test(t)) {
      const todas = caixinhas(d), ditas = todas.filter(k => palavras(k.nome).some(p => new RegExp('\\b' + p + '\\b').test(t))), ops = ditas.length ? ditas : todas;
      const tipo = /\b(guardei|separei|poupei|coloquei|botei|pus|depositei|guardar)\b/.test(t) ? 'guardar' : /\b(tirei|resgatei|saquei|peguei|tirar)\b/.test(t) ? 'tirar' : /\b(tenho|tem|saldo)\b/.test(t) ? 'acerto' : null;
      if (!todas.length) return { acao: 'falta', mensagem: 'Você ainda não tem caixinha.' };
      if (!tipo) return { acao: 'falta', mensagem: 'Escreva assim: guardei 100 na caixinha ' + ops[0].nome + ', ou: tirei 100 da caixinha ' + ops[0].nome + '.' };
      if (valor === null) return { acao: 'falta', mensagem: 'Falta o valor.' };
      const a = { acao: 'caixinha', tipo, valor, data: tipo === 'acerto' ? hoje : dia };
      return ops.length === 1 ? { ...a, caixinha: ops[0] } : { acao: 'escolher', qual: 'caixinha', opcoes: ops, pedido: a };
    }
    // Cartão citado na frase. "Pix" e "débito" querem dizer que saiu da conta.
    const vivos = cartoes(d).filter(k => !k.encerrado), citados = vivos.filter(k => palavras(k.nome).length && palavras(k.nome).every(p => new RegExp('\\b' + p + '\\b').test(t)));
    const generico = /\b(cartao(?! (sd|de memoria))|credito|fatura)\b/.test(t), noCartao = !/\b(pix|debito)\b/.test(t) && vivos.length && (citados.length || generico);
    const doCartao = !noCartao ? null : citados.length === 1 ? citados[0] : vivos.length === 1 ? vivos[0] : null;
    const semCartao = vivos.reduce((x, k) => palavras(k.nome).reduce((y, p) => y.replace(new RegExp('\\b' + p + '\\b', 'g'), ' '), x), resto).replace(/\b(cartao|credito|fatura)\b/g, ' ');

    if (/\b(tenho|saldo|estou com|to com)\b/.test(t) && valor !== null) return { acao: 'saldo', valor, data: hoje };

    if (/\b(fechei|vou receber|projeto novo|novo projeto|novo freela|freela novo)\b/.test(t)) {
      if (valor === null) return { acao: 'falta', mensagem: 'Qual o valor do projeto?' };
      return { acao: 'projeto', nome: nomeLivre() || 'Projeto novo', valor, previsto: futuro };
    }
    if (/\b(caiu|recebi|entrou|pagaram|pingou|depositaram|me pagou)\b/.test(t)) {
      const lista = aReceber(d, hoje, somaMes(mesDe(hoje), 1)), vistos = new Set();
      const unicos = lista.filter(x => { const k = x.item.id; if (vistos.has(k)) return false; vistos.add(k); return true; });
      const r = casar(resto, unicos, x => x.item.nome + ' ' + (x.tipo === 'fixo' ? 'fixo salario ' + x.item.origem : ''));
      if (r.length > 1) return { acao: 'escolher', qual: 'receber', opcoes: r, valor, data: dia };
      if (r.length === 1) {
        if (valor === null && r[0].valor == null) return { acao: 'falta', mensagem: 'Quanto caiu de ' + r[0].item.nome + '?' };
        return { acao: 'receber', alvo: r[0], valor: valor === null ? r[0].valor : valor, data: dia };
      }
      if (valor === null) return { acao: 'falta', mensagem: 'Não achei esse recebimento. Escreva também o valor.' };
      return { acao: 'entradaAvulsa', nome: nomeLivre() || 'Entrada avulsa', valor, data: dia };
    }
    if (/\b(paguei|quitei)\b/.test(t) && noCartao && (/\bfatura\b/.test(t) || !palavras(semCartao).length)) {
      const pend = contasPendentes(d, hoje).filter(x => x.fatura && (!doCartao || x.cartao.id === doCartao.id));
      if (!pend.length && doCartao) { const f = cartao(d, doCartao, hoje).fatura; if (f.itens.length || valor !== null) pend.push(f); }
      if (!pend.length) return { acao: 'falta', mensagem: 'Nenhuma fatura em aberto.' };
      if (new Set(pend.map(x => x.cartao.id)).size > 1) return { acao: 'escolher', qual: 'fatura', opcoes: pend, valor, data: dia };
      return { acao: 'pagar', conta: pend[0].conta, fatura: pend[0], ym: pend[0].ym, valor: valor === null ? pend[0].valor : valor, data: dia };
    }
    if (/\b(paguei|quitei)\b/.test(t)) {
      const ativas = d.contas.filter(c => !c.estimativa && ativa(c, mesDe(hoje)));
      const r = casar(resto, ativas, c => c.nome);
      if (r.length > 1) return { acao: 'escolher', qual: 'pagar', opcoes: r, valor, data: dia };
      if (r.length === 1) {
        const c = r[0], pend = contasPendentes(d, hoje).find(p => p.conta.id === c.id), k = c.cartao && cartoes(d).find(i => i.id === c.cartao);
        if (k) return { acao: 'falta', mensagem: c.nome + ' vem na fatura do ' + k.nome + '. Quando pagar a fatura, escreva: paguei a fatura do ' + k.nome + '.' };
        if (!pend) return { acao: 'falta', mensagem: c.nome + ' já está paga em ' + nomeMes(mesDe(hoje)) + '.' };
        return { acao: 'pagar', conta: c, ym: pend.ym, valor: valor === null ? c.valor : valor, data: dia };
      }
    }
    if (valor === null) return { acao: 'falta', mensagem: 'Falta o valor. Exemplo: 80 mercado' };
    const chave = noCartao ? semCartao : limpa(resto), orc = ORCAMENTO.find(o => o[0].test(chave));
    const conta = orc && d.contas.find(c => c.estimativa && orc[1].test(limpa(c.nome)));
    const cat = CATEGORIAS.find(c => c[2].test(chave));
    const extra = !noCartao ? {} : doCartao ? { cartao: doCartao.id } : { qualCartao: vivos };
    if (parcelas > 1) return { acao: 'parcelado', ...extra, nome: nomeLivre() || 'Compra parcelada', parcelas, parcela: porParcela ? valor : cent(valor / parcelas), tipo: cat ? cat[1] : 'Pessoal', inicio: doCartao ? faturaDe(doCartao, dia) : somaMes(mesDe(hoje), 1) };
    return { acao: 'gasto', ...extra, descricao: nomeLivre(ditoFixo) || 'Gasto', ...(ditoFixo && !naoFixo ? { fixa: true } : {}), valor, data: dia, tipo: conta ? conta.tipo : cat ? cat[1] : 'Pessoal', categoria: conta ? conta.categoria : cat ? cat[0] : 'Outros', orcamento: conta ? conta.id : null };
  }

  // ---------- gravar ----------
  const numero = s => {
    s = String(s == null ? '' : s).replace(/[^\d.,-]/g, ''); if (!/\d/.test(s)) return null;
    s = /,/.test(s) ? s.replace(/\./g, '').replace(',', '.') : /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
    const n = parseFloat(s); return isFinite(n) ? cent(n) : null;
  };
  const novoId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const bruto = s => String(s).toLowerCase();
  // Executa uma ação em `d` (muda o objeto) e devolve a frase do que foi feito.
  function aplicar(d, a, agora) {
    if (a.acao !== 'receber' && a.acao !== 'entradaAvulsa') return executar(d, a, agora);
    const antes = aGuardar(d).map(x => x.chave), frase = executar(d, a, agora); return frase + lembrete(d, antes);
  }
  function executar(d, a, agora) {
    const em = agora || new Date().toISOString();
    if (a.acao === 'saldo') { d.saldos.push({ id: novoId('s'), data: a.data, valor: a.valor, em }); return 'Saldo: ' + reais(a.valor); }
    if (a.acao === 'caixinha') {
      const k = caixinhas(d).find(i => i.id === a.caixinha.id), tem = naCaixinha(k);
      if (a.tipo === 'tirar' && a.valor > tem) throw new Error('A caixinha ' + k.nome + ' só tem ' + reais(tem) + '.');
      const g = regraPoupar(d), de = a.tipo === 'guardar' && g && g.caixinha.id === k.id ? a.de || cobre(d, a.valor) : [];
      k.movs.push({ id: novoId('m'), ...(de.length ? { de } : {}), tipo: a.tipo, data: a.data, valor: a.tipo === 'guardar' ? a.valor : a.tipo === 'tirar' ? -a.valor : cent(a.valor - tem), em });
      return (a.tipo === 'guardar' ? 'Guardou ' + reais(a.valor) + ' na caixinha ' : a.tipo === 'tirar' ? 'Tirou ' + reais(a.valor) + ' da caixinha ' : 'Agora tem ' + reais(a.valor) + ' na caixinha ') + k.nome;
    }
    if (a.acao === 'projeto') { d.projetos.push({ id: novoId('p'), nome: a.nome, origem: a.origem || 'Clientes diretos', valor: a.valor, previsto: a.previsto || null, recebido: null, mei: true, obs: '' }); return 'Projeto novo: ' + a.nome + ', ' + reais(a.valor); }
    if (a.acao === 'entradaAvulsa') { d.projetos.push({ id: novoId('p'), nome: a.nome, origem: 'Avulso', valor: a.valor, previsto: a.data, recebido: a.data, recebidoEm: em, mei: a.mei !== false, obs: '' }); return 'Entrou ' + reais(a.valor) + ' de ' + a.nome; }
    if (a.acao === 'receber') {
      const x = a.alvo;
      if (x.tipo === 'fixo') { const f = d.fixos.find(i => i.id === x.item.id); f.recebidos[x.ym] = { data: a.data, valor: a.valor, em }; return 'Entrou ' + reais(a.valor) + ' de ' + f.nome; }
      const p = d.projetos.find(i => i.id === x.item.id), falta = cent((p.valor || 0) - a.valor);
      if (a.resto && falta > 0) { d.projetos.push({ ...p, id: novoId('p'), nome: p.nome.replace(/ \(resto\)$/, '') + ' (resto)', valor: falta }); }
      Object.assign(p, { valor: a.valor, recebido: a.data, recebidoEm: em });
      return 'Entrou ' + reais(a.valor) + ' de ' + p.nome + (a.resto && falta > 0 ? '. Ainda faltam ' + reais(falta) : '');
    }
    if (a.acao === 'pagar' && a.fatura) { const k = cartoes(d).find(i => i.id === a.conta.id); k.pagos[a.ym] = { data: a.data, valor: a.valor, em, itens: itensFatura(d, k, a.ym).filter(i => i.tipo === 'conta').map(i => i.ref.id) }; return 'Paga: fatura ' + k.nome + ', ' + reais(a.valor); }
    const k = a.cartao && cartoes(d).find(i => i.id === a.cartao), onde = k ? ', no cartão ' + k.nome : '';
    if (a.acao === 'pagar') { const c = d.contas.find(i => i.id === a.conta.id); c.pagos[a.ym] = { data: a.data, valor: a.valor, em }; return 'Paga: ' + c.nome + ', ' + reais(a.valor); }
    if (a.acao === 'gasto') { d.gastos.push({ id: novoId('g'), data: a.data, descricao: a.descricao, valor: a.valor, tipo: a.tipo, categoria: a.categoria, orcamento: a.orcamento || null, em, ...(k ? { cartao: k.id, fatura: faturaDe(k, a.data) } : {}) });
      const f = a.fixa ? '. ' + marcarFixa(d, d.gastos[d.gastos.length - 1].id, a.data) : ''; return 'Gasto: ' + a.descricao + ', ' + reais(a.valor) + onde + f; }
    if (a.acao === 'parcelado') {
      d.contas.push({ id: novoId('c'), nome: a.nome + ' (' + a.parcelas + 'x)', tipo: a.tipo, categoria: 'Parcelas', valor: a.parcela, dia: a.dia || null, estimativa: false, inicio: a.inicio, fim: somaMes(a.inicio, a.parcelas - 1), pagos: {}, ...(k ? { cartao: k.id } : {}) });
      return a.nome + ': ' + a.parcelas + 'x de ' + reais(a.parcela) + onde;
    }
    throw new Error('Ação desconhecida: ' + a.acao);
  }

  // ---------- celular ----------
  // Cada lançamento do iPhone chega como um arquivo "AAAA-MM-DD HH.MM.SS.txt". O que tiver dúvida fica em d.celular.pendentes.
  function importar(d, itens, agora) {
    const cel = d.celular = d.celular || { pendentes: [], lidos: [] }, feitos = []; let duvidas = 0;
    for (const it of itens) {
      if (cel.lidos.includes(it.nome)) continue;
      cel.lidos.push(it.nome);
      const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2})\.(\d{2})\.(\d{2})/.exec(it.nome); let quando = m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : agora;
      if (!(quando <= agora)) quando = agora;
      const dia = isoDe(quando), texto = String(it.texto || '').replace(/\s+/g, ' ').replace(/[.!]+$/, '').trim().slice(0, 300);
      if (!texto) continue;
      const numeros = (texto.replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b|\bdia \d{1,2}\b|\b\d{1,2} ?(x|vezes|parcelas)\b/gi, ' ').match(/\d[\d.,]*/g) || []).length;
      let a = null; try { a = interpretar(texto, d, dia); } catch (e) { a = null; }
      const parcial = a && a.acao === 'receber' && a.alvo.tipo === 'projeto' && a.alvo.valor > a.valor;
      if (a && a.acao !== 'falta' && a.acao !== 'escolher' && !a.qualCartao && !parcial && numeros < 2) {
        try { feitos.push(aplicar(d, a, quando.toISOString())); continue; } catch (e) { /* vira dúvida */ }
      }
      cel.pendentes.push({ id: novoId('i'), texto, data: dia }); duvidas++;
    }
    cel.lidos = cel.lidos.slice(-400);
    return { feitos, duvidas };
  }
  // Texto curto que o iPhone mostra e a Siri lê.
  function resumo(d, hoje) {
    const m = mesAtual(d, hoje), L = [], r = v => reais(Math.round(v), false), limite = somaDias(hoje, 7);
    L.push('Você tem ' + r(m.saldo) + '.', 'Fim de ' + nomeMes(m.ym) + ': ' + r(m.fechaSem) + (m.faltaProjeto ? '. Se os projetos caírem: ' + r(m.fechaCom) : '') + '.');
    const bloco = (t, l) => { if (l.length) L.push('', t, ...l); };
    const dataCurta = x => +x.slice(8) + '/' + x.slice(5, 7);
    bloco('Vence logo', contasPendentes(d, hoje, mesDe(limite)).filter(x => !x.semDia && x.vence <= limite).map(x => x.conta.nome + ': ' + r(x.valor) + (x.atrasada ? ', venceu ' : ', dia ') + dataCurta(x.vence)));
    bloco('Para cair', aReceber(d, hoje, mesDe(limite)).filter(x => x.data && x.data <= limite).map(x => x.item.nome + ': ' + (x.valor == null ? 'a combinar' : r(x.valor)) + (x.atrasada ? ', era para ' : ', dia ') + dataCurta(x.data)));
    bloco('Ainda pode gastar', orcamentos(d, mesDe(hoje)).map(o => o.conta.nome + ': ' + (o.resta < 0 ? 'passou ' + r(-o.resta) : r(o.resta))));
    bloco('Livre nos cartões', cartoes(d).filter(k => !k.encerrado).map(k => k.nome + ': ' + r(cartao(d, k, hoje).livre)));
    bloco('Caixinhas', caixinhas(d).filter(k => naCaixinha(k)).map(k => k.nome + ': ' + r(naCaixinha(k))));
    const ag = aGuardar(d); if (ag.length) L.push('', 'Falta guardar ' + r(soma(ag, x => x.valor)) + ' na caixinha ' + regraPoupar(d).caixinha.nome + '.');
    const p = d.celular ? d.celular.pendentes.length : 0; if (p) L.push('', p + (p > 1 ? ' lançamentos do celular esperam' : ' lançamento do celular espera') + ' sua conferência no Mac.');
    return L.join('\n');
  }

  // Confere se o arquivo tem o formato esperado antes de usar ou gravar.
  function conferir(d) {
    const erro = m => { throw new Error('Arquivo de dados com problema: ' + m); };
    if (!d || typeof d !== 'object') erro('vazio');
    for (const k of ['saldos', 'fixos', 'projetos', 'contas', 'gastos']) if (!Array.isArray(d[k])) erro('falta ' + k);
    if (!/^\d{4}-\d{2}$/.test(d.comeco || '')) erro('começo'); if (!d.mei || !d.mei.limites) erro('limites do MEI');
    const dt = x => /^\d{4}-\d{2}-\d{2}$/.test(x), num = x => typeof x === 'number' && isFinite(x);
    d.saldos.forEach(s => { if (!dt(s.data) || !num(s.valor)) erro('saldo'); });
    if (d.celular !== undefined && (!d.celular || !Array.isArray(d.celular.pendentes) || !Array.isArray(d.celular.lidos))) erro('celular');
    if (d.caixinhas !== undefined && !Array.isArray(d.caixinhas)) erro('caixinhas');
    caixinhas(d).forEach(k => { if (!k.id || !k.nome || !Array.isArray(k.movs) || k.movs.some(m => !dt(m.data) || !num(m.valor))) erro('caixinha ' + k.nome); });
    if (d.poupar !== undefined && (!d.poupar || !num(d.poupar.pct) || d.poupar.pct < 0 || d.poupar.pct > 100 || !d.poupar.desde || !Array.isArray(d.poupar.pulados))) erro('regra de guardar');
    if (d.cartoes !== undefined && !Array.isArray(d.cartoes)) erro('cartões');
    const ids = new Set(cartoes(d).map(k => k.id)), dm = x => x == null || (Number.isInteger(x) && x >= 1 && x <= 31);
    cartoes(d).forEach(k => { if (!k.id || !k.nome || !num(k.limite) || k.limite < 0 || !dm(k.vence) || !dm(k.fecha) || !/^\d{4}-\d{2}$/.test(k.inicio || '') || typeof k.pagos !== 'object') erro('cartão ' + k.nome); for (const m in k.pagos) if (!dt(k.pagos[m].data) || !num(k.pagos[m].valor)) erro('fatura ' + k.nome); });
    d.contas.forEach(c => { if (c.cartao && !ids.has(c.cartao)) erro('cartão da conta ' + c.nome); });
    d.gastos.forEach(g => { if (g.cartao && (!ids.has(g.cartao) || !/^\d{4}-\d{2}$/.test(g.fatura || ''))) erro('cartão do gasto ' + g.descricao); });
    d.gastos.forEach(g => { if (!dt(g.data) || !num(g.valor)) erro('gasto ' + g.descricao); });
    d.projetos.forEach(p => { if (!p.id || !p.nome || (p.valor !== null && !num(p.valor)) || (p.previsto && !dt(p.previsto)) || (p.recebido && !dt(p.recebido))) erro('projeto ' + p.nome); });
    d.contas.forEach(c => { if (!c.id || !c.nome || !num(c.valor) || typeof c.pagos !== 'object') erro('conta ' + c.nome); for (const m in c.pagos) if (!dt(c.pagos[m].data) || !num(c.pagos[m].valor)) erro('pagamento de ' + c.nome); });
    d.fixos.forEach(f => { if (!f.id || !f.nome || !num(f.valor) || typeof f.recebidos !== 'object') erro('fixo ' + f.nome); for (const m in f.recebidos) if (!dt(f.recebidos[m].data) || !num(f.recebidos[m].valor)) erro('recebimento de ' + f.nome); });
    return d;
  }

  // Dados de quem está começando agora.
  const vazio = hoje => ({ comeco: mesDe(hoje), reserva: 0, saldos: [], fixos: [], projetos: [], contas: [], gastos: [], cartoes: [], caixinhas: [], mei: { limites: {}, jaEmitido: {} } });

  const api = { vazio, despesas, gastoFixo, contaParecida, marcarFixa, desmarcarFixa, alternarConta, mesInteiro, regraPoupar, aGuardar, importar, resumo, caixinhas, naCaixinha, guardado, cartoes, cartao, fatura, faturaDe, itensFatura, quitada, numero, novoId, aplicar, conferir, mesDe, isoDe, somaMes, somaDias, diasNoMes, dataNoMes, cent, soma, reais, nomeMes, ativa, gastoNoOrcamento, contasPendentes, orcamentos, aReceber, recebidos, pagamentos, ultimoSaldo, saldoAtual, mesAtual, projecao, mei, compra, avisos, interpretar, limpa };
  if (typeof module !== 'undefined') module.exports = api; else raiz.Fin = api;
})(this);
