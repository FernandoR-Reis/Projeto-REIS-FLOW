// =============================================================
//  REIS FLOW — CRUD: salvar dados reais no Supabase
//  Cada função lê os campos do modal, valida e grava no banco.
// =============================================================

// Gera um código sequencial simples baseado na data/hora
function gerarCodigo(prefixo) {
  const agora = Date.now().toString().slice(-5);
  return `${prefixo}-${agora}`;
}

const CRUD_DEMO_CLIENTES_STORAGE_KEY = 'reisflow_demo_clientes';
const CLIENTE_EMAILS_STORAGE_KEY = 'reisflow_cliente_emails';
const ORCAMENTO_STATUS_CLIENTE_PENDENTE = 'cliente_pendente';

window._orcamentoClienteOptionsCache = window._orcamentoClienteOptionsCache || [];
window._orcamentoClienteContext = window._orcamentoClienteContext || {
  returnFocusId: 'orc-cliente-search',
  mode: 'selected'
};

function lerMapaEmailsClientes() {
  try {
    const raw = window.ReisFlowTenantStorage?.getItem(CLIENTE_EMAILS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function salvarMapaEmailsClientes(mapa) {
  window.ReisFlowTenantStorage?.setItem(CLIENTE_EMAILS_STORAGE_KEY, JSON.stringify(mapa || {}));
}

function salvarEmailClientePorDoc(doc, email) {
  const chave = String(doc || '').replace(/\D/g, '');
  if (!chave) return;

  const mapa = lerMapaEmailsClientes();
  const valor = String(email || '').trim();
  if (valor) {
    mapa[chave] = valor;
  } else {
    delete mapa[chave];
  }
  salvarMapaEmailsClientes(mapa);
}

function getClienteEmailByDoc(doc) {
  const chave = String(doc || '').replace(/\D/g, '');
  if (!chave) return '';
  const mapa = lerMapaEmailsClientes();
  return String(mapa[chave] || '').trim();
}

function isErroPermissao(error) {
  if (!error) return false;
  const msg = [error.message, error.details, error.hint].filter(Boolean).join(' ').toLowerCase();
  return error.code === '42501'
    || error.status === 401
    || error.status === 403
    || msg.includes('row-level security')
    || msg.includes('permission denied')
    || msg.includes('jwt')
    || msg.includes('not authenticated')
    || msg.includes('violates row-level security policy');
}

function lerClientesDemoLocal() {
  if (typeof isLocalHost === 'function' && !isLocalHost()) {
    return [];
  }

  try {
    const raw = window.ReisFlowTenantStorage?.getItem(CRUD_DEMO_CLIENTES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function salvarClientesDemoLocal(lista) {
  if (typeof isLocalHost === 'function' && !isLocalHost()) {
    return;
  }

  window.ReisFlowTenantStorage?.setItem(CRUD_DEMO_CLIENTES_STORAGE_KEY, JSON.stringify(Array.isArray(lista) ? lista : []));
}

async function hasAuthenticatedSupabaseSession() {
  try {
    const { data } = await db.auth.getSession();
    return !!data?.session;
  } catch {
    return false;
  }
}

function isValidUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.trim());
}

function isLocalSessionlessMode(hasSupabaseSession) {
  return typeof isLocalHost === 'function'
    && isLocalHost()
    && !hasSupabaseSession;
}

function buildClienteUiRecord({ id, nome, tipo, doc, tel, email, status }, index = 0) {
  const cores = [
    'linear-gradient(135deg,#1B4F6B,#2176A3)',
    'linear-gradient(135deg,#4A1B8F,#7B3FC4)',
    'linear-gradient(135deg,#0F6E56,#1D9E75)',
    'linear-gradient(135deg,#6B3A1F,#A3612A)',
    'linear-gradient(135deg,#1A1D24,#3A4055)',
    'linear-gradient(135deg,#3B3B1A,#8A8A2A)'
  ];
  const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
  const iniciais = partes.length > 1
    ? `${partes[0][0]}${partes[partes.length - 1][0]}`
    : String(nome || '').slice(0, 2);

  return {
    id: id || null,
    name: nome,
    tipo,
    doc,
    tel: tel || '—',
    email: email || '',
    obras: 0,
    total: 'R$ —',
    status: status || 'ativo',
    initials: String(iniciais || 'CL').toUpperCase(),
    bg: cores[index % cores.length]
  };
}

function syncClienteUiList({ id, nome, tipo, doc, tel, email, status = 'ativo' }) {
  if (!Array.isArray(clientes) || !nome) return;

  const docKey = String(doc || '').replace(/\D/g, '');
  const nomeKey = String(nome || '').trim().toLowerCase();
  const indexUiById = id ? clientes.findIndex((item) => String(item.id || '') === String(id)) : -1;
  const indexUiByDoc = docKey ? clientes.findIndex((item) => String(item.doc || '').replace(/\D/g, '') === docKey) : -1;
  const indexUiByName = nomeKey ? clientes.findIndex((item) => String(item.name || '').trim().toLowerCase() === nomeKey) : -1;
  const indexUi = [indexUiById, indexUiByDoc, indexUiByName].find((idx) => idx >= 0) ?? -1;

  const uiRecord = buildClienteUiRecord({ id, nome, tipo, doc, tel, email, status }, Math.max(indexUi, 0));
  if (indexUi >= 0) {
    clientes[indexUi] = { ...clientes[indexUi], ...uiRecord };
  } else {
    clientes.unshift(uiRecord);
  }
}

async function ensureClientePendenteVisivel(nome, options = {}) {
  const nomeLimpo = String(nome || '').trim();
  if (!nomeLimpo) return null;

  const nomeKey = nomeLimpo.toLowerCase();
  const existenteUi = Array.isArray(clientes)
    ? clientes.find((item) => String(item?.name || '').trim().toLowerCase() === nomeKey)
    : null;
  if (existenteUi) return existenteUi;

  const isAdminLocalFallback = !!options.isAdminLocalFallback;
  const hasSupabaseSession = !!options.hasSupabaseSession;

  if (isAdminLocalFallback) {
    return salvarClienteEmModoLocal({
      nome: nomeLimpo,
      tipo: null,
      doc: null,
      tel: '',
      email: '',
      endereco: '',
      observacoes: 'Cliente criado automaticamente a partir de orçamento pendente.',
      status: 'ativo'
    });
  }

  if (!hasSupabaseSession) {
    syncClienteUiList({ id: null, nome: nomeLimpo, tipo: '', doc: '', tel: '', email: '', status: 'ativo' });
    return { id: null, nome: nomeLimpo };
  }

  try {
    const { data: existentes, error: findError } = await db
      .from('clientes')
      .select('id, nome, tipo_documento, documento, telefone, email, status')
      .eq('nome', nomeLimpo)
      .limit(1);

    if (!findError && Array.isArray(existentes) && existentes.length > 0) {
      const encontrado = existentes[0];
      syncClienteUiList({
        id: encontrado.id,
        nome: encontrado.nome,
        tipo: encontrado.tipo_documento || '',
        doc: encontrado.documento || '',
        tel: encontrado.telefone || '',
        email: encontrado.email || '',
        status: encontrado.status || 'ativo'
      });
      return { id: encontrado.id, nome: encontrado.nome };
    }

    const { data: criado, error: createError } = await db
      .from('clientes')
      .insert({
        nome: nomeLimpo,
        tipo_documento: null,
        documento: null,
        telefone: null,
        email: null,
        endereco: null,
        observacoes: 'Cliente criado automaticamente a partir de orçamento pendente.',
        status: 'ativo'
      })
      .select('id, nome, tipo_documento, documento, telefone, email, status')
      .single();

    if (createError) {
      syncClienteUiList({ id: null, nome: nomeLimpo, tipo: '', doc: '', tel: '', email: '', status: 'ativo' });
      return { id: null, nome: nomeLimpo };
    }

    syncClienteUiList({
      id: criado?.id || null,
      nome: criado?.nome || nomeLimpo,
      tipo: criado?.tipo_documento || '',
      doc: criado?.documento || '',
      tel: criado?.telefone || '',
      email: criado?.email || '',
      status: criado?.status || 'ativo'
    });
    return { id: criado?.id || null, nome: criado?.nome || nomeLimpo };
  } catch {
    syncClienteUiList({ id: null, nome: nomeLimpo, tipo: '', doc: '', tel: '', email: '', status: 'ativo' });
    return { id: null, nome: nomeLimpo };
  }
}

function salvarClienteEmModoLocal({ nome, tipo, doc, tel, email, endereco = '', observacoes = '', status = 'ativo', id = null }) {
  const docKey = String(doc || '').replace(/\D/g, '');
  const nomeKey = String(nome || '').trim().toLowerCase();
  const listaAtual = lerClientesDemoLocal();
  const registroLocal = {
    id: id || `local:${docKey || Date.now()}`,
    nome,
    tipo_documento: tipo || null,
    documento: doc || null,
    telefone: tel || null,
    email: email || '',
    status,
    endereco,
    observacoes
  };

  const indexLocal = id
    ? listaAtual.findIndex((item) => String(item.id || '') === String(id))
    : listaAtual.findIndex((item) => {
        const itemDocKey = String(item.documento || '').replace(/\D/g, '');
        const itemNomeKey = String(item.nome || '').trim().toLowerCase();
        if (docKey && itemDocKey) return itemDocKey === docKey;
        return !!nomeKey && itemNomeKey === nomeKey;
      });
  if (indexLocal >= 0) {
    listaAtual[indexLocal] = { ...listaAtual[indexLocal], ...registroLocal, id: listaAtual[indexLocal].id || registroLocal.id };
  } else {
    listaAtual.unshift(registroLocal);
  }
  salvarClientesDemoLocal(listaAtual);

  if (Array.isArray(clientes)) {
    const uiRecord = buildClienteUiRecord({
      id: indexLocal >= 0 ? (listaAtual[indexLocal]?.id || registroLocal.id) : registroLocal.id,
      nome,
      tipo,
      doc,
      tel,
      email,
      status
    }, 0);
    const indexUiById = id ? clientes.findIndex((item) => String(item.id || '') === String(id)) : -1;
    const indexUi = indexUiById >= 0 ? indexUiById : clientes.findIndex((item) => String(item.doc || '').replace(/\D/g, '') === docKey);
    const indexUiByName = clientes.findIndex((item) => String(item.name || '').trim().toLowerCase() === nomeKey);
    const finalIndexUi = indexUi >= 0 ? indexUi : indexUiByName;
    if (finalIndexUi >= 0) {
      clientes[finalIndexUi] = { ...clientes[finalIndexUi], ...uiRecord };
    } else {
      clientes.unshift(uiRecord);
    }
  }

  salvarEmailClientePorDoc(doc, email);

  return registroLocal;
}

// Converte "R$ 148.000" ou "148000" para número
function parseMoeda(str) {
  if (!str) return 0;
  return parseFloat(str.replace(/[^\d,]/g, '').replace(',', '.')) || 0;
}

function parseMoedaDigitada(str) {
  const valor = String(str || '').trim();
  if (!valor) return 0;
  if (valor.includes(',') || valor.includes('.')) return parseMoeda(valor);
  const digits = valor.replace(/\D/g, '');
  return digits ? Number(digits) / 100 : 0;
}

function formatarMoedaInput(input) {
  if (!input) return;

  const digits = String(input.value || '').replace(/\D/g, '');
  if (!digits) {
    input.value = '';
    return;
  }

  const amount = Number(digits) / 100;
  input.value = amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function getValidadeAutomaticaIso() {
  const date = new Date();
  date.setDate(date.getDate() + 15);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatarDataPtBr(isoDate) {
  if (!isoDate) return '—';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR');
}

function gerarReferenciaFinanceira(prefixo) {
  const sufixo = Date.now().toString().slice(-6);
  return `${prefixo}-${sufixo}`;
}

function inferirStatusFinanceiro(vencimentoIso, tipo) {
  const statusAberto = 'pendente';
  if (!vencimentoIso) return statusAberto;

  const venc = new Date(`${vencimentoIso}T00:00:00`);
  if (Number.isNaN(venc.getTime())) return statusAberto;

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  if (venc < hoje) return 'vencido';
  if (venc > hoje) return 'futuro';
  return statusAberto;
}

async function salvarLancamentoFinanceiro() {
  const tipo = String(document.getElementById('fin-tipo')?.value || 'receber').toLowerCase();
  const editRef = String(document.getElementById('fin-edit-ref')?.value || '').trim();
  if (!requireModulePermission('financeiro', editRef ? 'edit' : 'create', editRef ? 'editar lançamentos financeiros' : 'criar lançamentos financeiros')) return;
  const currentStatus = String(document.getElementById('fin-status-current')?.value || '').trim().toLowerCase();
  const descricao = String(document.getElementById('fin-descricao')?.value || '').trim();
  const valorRaw = String(document.getElementById('fin-valor')?.value || '').trim();
  const vencimento = String(document.getElementById('fin-vencimento')?.value || '').trim();
  const categoria = String(document.getElementById('fin-categoria')?.value || '').trim() || 'Serviços';
  const obraId = String(document.getElementById('fin-obra-id')?.value || '').trim() || null;
  const clienteRaw = String(document.getElementById('fin-cliente-id')?.value || '').trim();
  const fornecedor = String(document.getElementById('fin-fornecedor')?.value || '').trim();
  const valor = parseMoeda(valorRaw);

  if (!descricao) {
    showFieldError('fin-descricao', 'Informe a descrição do lançamento.');
    return;
  }
  if (!valor || valor <= 0) {
    showFieldError('fin-valor', 'Informe um valor válido.');
    return;
  }
  if (!vencimento) {
    showFieldError('fin-vencimento', 'Informe o vencimento do lançamento.');
    return;
  }

  try {
    if (tipo === 'receber') {
      const clienteId = await resolverClienteId(clienteRaw, 'fin-cliente-id');
      if (!clienteId) {
        showFieldError('fin-cliente-id', 'Selecione um cliente válido para o lançamento a receber.');
        return;
      }

      const status = editRef && currentStatus ? currentStatus : inferirStatusFinanceiro(vencimento, 'receber');

      if (editRef) {
        const { data, error } = await db
          .from('financeiro_receber')
          .update({ cliente_id: clienteId, obra_id: obraId, descricao, valor, vencimento, status })
          .eq('referencia', editRef)
          .select('referencia, descricao, valor, vencimento, status, clientes(nome), obras(codigo)')
          .single();

        if (error) throw error;

        const idx = financRec.findIndex((item) => String(item.ref || '') === editRef);
        if (idx >= 0) {
          financRec[idx] = {
            ref: data?.referencia || editRef,
            client: data?.clientes?.nome || '—',
            obra: data?.obras?.codigo || '—',
            desc: data?.descricao || descricao,
            valor: `R$ ${Number(data?.valor || valor).toLocaleString('pt-BR')}`,
            venc: formatarDataPtBr(data?.vencimento || vencimento),
            status: data?.status || status,
            updatedAt: data?.updated_at || new Date().toISOString()
          };
        }
      } else {
        const referencia = gerarReferenciaFinanceira('REC');
        const { data, error } = await db
          .from('financeiro_receber')
          .insert({
            referencia,
            cliente_id: clienteId,
            obra_id: obraId,
            descricao,
            valor,
            vencimento,
            status
          })
          .select('referencia, descricao, valor, vencimento, status, clientes(nome), obras(codigo)')
          .single();

        if (error) throw error;

        if (Array.isArray(financRec)) {
          financRec.unshift({
            ref: data?.referencia || referencia,
            client: data?.clientes?.nome || '—',
            obra: data?.obras?.codigo || '—',
            desc: data?.descricao || descricao,
            valor: `R$ ${Number(data?.valor || valor).toLocaleString('pt-BR')}`,
            venc: formatarDataPtBr(data?.vencimento || vencimento),
            status: data?.status || status,
            updatedAt: data?.updated_at || new Date().toISOString()
          });
        }
      }
    } else {
      if (!fornecedor) {
        showFieldError('fin-fornecedor', 'Informe o fornecedor para o lançamento a pagar.');
        return;
      }

      const status = editRef && currentStatus ? currentStatus : inferirStatusFinanceiro(vencimento, 'pagar');

      if (editRef) {
        const { data, error } = await db
          .from('financeiro_pagar')
          .update({ fornecedor, categoria, valor, vencimento, status })
          .eq('referencia', editRef)
          .select('referencia, fornecedor, categoria, valor, vencimento, status')
          .single();

        if (error) throw error;

        const idx = financPag.findIndex((item) => String(item.ref || '') === editRef);
        if (idx >= 0) {
          financPag[idx] = {
            ref: data?.referencia || editRef,
            forn: data?.fornecedor || fornecedor,
            cat: data?.categoria || categoria,
            valor: `R$ ${Number(data?.valor || valor).toLocaleString('pt-BR')}`,
            venc: formatarDataPtBr(data?.vencimento || vencimento),
            status: data?.status || status,
            updatedAt: data?.updated_at || new Date().toISOString()
          };
        }
      } else {
        const referencia = gerarReferenciaFinanceira('PAG');
        const { data, error } = await db
          .from('financeiro_pagar')
          .insert({
            referencia,
            fornecedor,
            categoria,
            valor,
            vencimento,
            status
          })
          .select('referencia, fornecedor, categoria, valor, vencimento, status')
          .single();

        if (error) throw error;

        if (Array.isArray(financPag)) {
          financPag.unshift({
            ref: data?.referencia || referencia,
            forn: data?.fornecedor || fornecedor,
            cat: data?.categoria || categoria,
            valor: `R$ ${Number(data?.valor || valor).toLocaleString('pt-BR')}`,
            venc: formatarDataPtBr(data?.vencimento || vencimento),
            status: data?.status || status,
            updatedAt: data?.updated_at || new Date().toISOString()
          });
        }
      }
    }

    if (typeof populateFin === 'function') populateFin();
    if (typeof drawFluxo === 'function') drawFluxo();
    if (typeof refreshNotificationBadge === 'function') refreshNotificationBadge();
    if (typeof resetLancamentoModal === 'function') resetLancamentoModal();
    closeModal('modal-lancamento');
    showToast(editRef ? 'Lançamento financeiro atualizado com sucesso!' : 'Lançamento financeiro criado com sucesso!', 'success');
  } catch (error) {
    console.error(error);
    showToast(`Erro ao salvar lançamento: ${friendlyErrorMessage(error, 'falha desconhecida')}`, 'error');
  }
}

function createOrcamentoLineHtml(desc = '', qtd = 1, unit = 0) {
  const descEscaped = String(desc || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const quantidade = Number(qtd) > 0 ? Number(qtd) : 1;
  const valorUnit = Number(unit) > 0 ? Number(unit) : 0;
  const total = Number(quantidade * valorUnit).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const valorUnitFmt = Number(valorUnit).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  return `<div class="budget-line"><input placeholder="Serviço / Material" value="${descEscaped}" style="grid-column:1"><input value="${quantidade}" style="width:100%;text-align:center" oninput="calcLine(this)"><input value="${valorUnitFmt}" placeholder="R$ 0,00" inputmode="decimal" oninput="formatarMoedaInput(this); calcLine(this)" onblur="formatarMoedaInput(this); calcLine(this)"><span class="line-total">${total}</span><button class="budget-line-remove" onclick="this.parentElement.remove();calcTotals()"><i class="ti ti-x"></i></button></div>`;
}

function resetOrcamentoModal() {
  const title = document.getElementById('modal-orc-title');
  const btnSalvar = document.getElementById('btn-salvar-orc');
  const editId = document.getElementById('orc-edit-id');
  const validadeInfo = document.getElementById('orc-validade-info');

  if (title) {
    title.innerHTML = '<i class="ti ti-file-dollar" style="margin-right:8px;color:var(--petrol-light)"></i>Novo Orçamento';
  }
  if (btnSalvar) {
    btnSalvar.innerHTML = '<i class="ti ti-check"></i>Salvar orçamento';
  }
  if (editId) editId.value = '';

  const clienteSel = document.getElementById('orc-cliente-id');
  if (clienteSel) clienteSel.value = '';
  const clienteSearch = document.getElementById('orc-cliente-search');
  if (clienteSearch) clienteSearch.value = '';
  setOrcamentoClienteMode('selected');
  const descricao = document.getElementById('orc-descricao');
  if (descricao) descricao.value = '';

  const margem = document.getElementById('modal-margem');
  const desconto = document.getElementById('modal-desconto');
  const desloc = document.getElementById('modal-desloc');
  if (margem) margem.value = '30';
  if (desconto) {
    desconto.value = '0';
    desconto.dataset.legacyValueUnknown = 'false';
  }
  if (desloc) {
    desloc.value = '0';
    desloc.dataset.legacyValueUnknown = 'false';
  }

  const linhas = document.getElementById('orc-modal-lines');
  if (linhas) {
    linhas.innerHTML = createOrcamentoLineHtml();
  }

  if (validadeInfo) {
    validadeInfo.textContent = `Validade automática: ${formatarDataPtBr(getValidadeAutomaticaIso())} (15 dias).`;
  }
  const validadeView = document.getElementById('orc-validade-view');
  if (validadeView) validadeView.value = `${formatarDataPtBr(getValidadeAutomaticaIso())} (15 dias)`;

  setOrcamentoClienteFeedback('Pesquise, selecione ou cadastre um cliente sem sair do orçamento.');
  renderOrcamentoClienteResults('');

  if (typeof calcTotals === 'function') calcTotals();
}

async function editOrcamento(orcamentoId) {
  const id = String(orcamentoId || '').trim();
  if (!id) {
    showToast('Orçamento sem identificador para edição.', 'warning');
    return;
  }

  const registro = (Array.isArray(orcamentos) ? orcamentos : []).find((o) => String(o.id || '') === id);
  if (!registro) {
    showToast('Orçamento não encontrado para edição.', 'warning');
    return;
  }

  openModal('modal-novo-orc');

  if (typeof carregarClientesNoSelect === 'function') {
    await carregarClientesNoSelect('orc-cliente-id');
  }

  const title = document.getElementById('modal-orc-title');
  const btnSalvar = document.getElementById('btn-salvar-orc');
  const editId = document.getElementById('orc-edit-id');
  const clienteSel = document.getElementById('orc-cliente-id');
  const descricao = document.getElementById('orc-descricao');
  const margem = document.getElementById('modal-margem');
  const desconto = document.getElementById('modal-desconto');
  const desloc = document.getElementById('modal-desloc');
  const validadeInfo = document.getElementById('orc-validade-info');

  if (title) {
    title.innerHTML = '<i class="ti ti-edit" style="margin-right:8px;color:var(--petrol-light)"></i>Editar Orçamento';
  }
  if (btnSalvar) {
    btnSalvar.innerHTML = '<i class="ti ti-device-floppy"></i>Salvar alterações';
  }
  if (editId) editId.value = id;
  if (clienteSel) clienteSel.value = registro.clientId || '';
  if (descricao) descricao.value = registro.desc || '';
  if (margem) margem.value = String(parseFloat(String(registro.margem || '').replace(',', '.')) || 0);
  if (desconto) {
    desconto.value = registro.desconto == null ? '' : String(registro.desconto);
    desconto.dataset.legacyValueUnknown = registro.desconto == null ? 'true' : 'false';
  }
  if (desloc) {
    desloc.value = registro.deslocamento == null ? '' : String(registro.deslocamento);
    desloc.dataset.legacyValueUnknown = registro.deslocamento == null ? 'true' : 'false';
  }
  if (validadeInfo) {
    validadeInfo.textContent = `Validade atual: ${registro.validade || '—'} · nova validade automática ao salvar: ${formatarDataPtBr(getValidadeAutomaticaIso())}.`;
  }
  const validadeView = document.getElementById('orc-validade-view');
  if (validadeView) validadeView.value = registro.validade || formatarDataPtBr(getValidadeAutomaticaIso());

  if (registro.status === ORCAMENTO_STATUS_CLIENTE_PENDENTE) {
    const nomePendente = registro.pendingClientName || registro.client || '';
    const clienteSearch = document.getElementById('orc-cliente-search');
    if (clienteSearch) clienteSearch.value = nomePendente;
    setOrcamentoClienteMode(ORCAMENTO_STATUS_CLIENTE_PENDENTE);
    setOrcamentoClienteFeedback(`Cliente pendente neste orçamento: ${nomePendente || 'não informado'}.`, 'pending');
  } else {
    setOrcamentoClienteSelection(registro.clientId || '', registro.client || '', { mode: 'selected' });
  }

  const linhas = document.getElementById('orc-modal-lines');
  if (!linhas) return;

  if (String(id).startsWith('local-orc:')) {
    const itensLocais = Array.isArray(registro.itens) ? registro.itens : [];
    linhas.innerHTML = '';
    if (itensLocais.length > 0) {
      itensLocais.forEach((item) => {
        linhas.insertAdjacentHTML('beforeend', createOrcamentoLineHtml(item.descricao, item.quantidade, item.valor_unitario));
      });
    } else {
      linhas.innerHTML = createOrcamentoLineHtml();
    }
    if (typeof calcTotals === 'function') calcTotals();
    return;
  }

  const { data: itens, error } = await db
    .from('orcamento_itens')
    .select('descricao, quantidade, valor_unitario')
    .eq('orcamento_id', id)
    .order('created_at', { ascending: true });

  if (error) {
    showToast('Falha ao carregar itens para edição.', 'warning');
    linhas.innerHTML = createOrcamentoLineHtml();
    calcTotals();
    return;
  }

  linhas.innerHTML = '';
  if (Array.isArray(itens) && itens.length > 0) {
    itens.forEach((item) => {
      linhas.insertAdjacentHTML('beforeend', createOrcamentoLineHtml(item.descricao, item.quantidade, item.valor_unitario));
    });
  } else {
    linhas.innerHTML = createOrcamentoLineHtml();
  }

  if (typeof calcTotals === 'function') calcTotals();
}

function somenteDigitos(valor) {
  return String(valor || '').replace(/\D/g, '');
}

function formatarCpf(digitos) {
  const d = somenteDigitos(digitos).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function formatarCnpj(digitos) {
  const d = somenteDigitos(digitos).slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

function formatarDocumentoPorTipo(valor, tipo) {
  const digitos = somenteDigitos(valor);
  return tipo === 'CPF' ? formatarCpf(digitos) : formatarCnpj(digitos);
}

function formatarTelefoneBr(valor) {
  const d = somenteDigitos(valor).slice(0, 11);
  if (d.length === 0) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

function setClienteDocType(tipo) {
  const tipoEl = document.getElementById('cli-tipo');
  const docEl = document.getElementById('cli-doc');
  const btnCpf = document.getElementById('cli-tipo-cpf');
  const btnCnpj = document.getElementById('cli-tipo-cnpj');

  if (!tipoEl || !docEl || !btnCpf || !btnCnpj) return;

  const tipoFinal = tipo === 'CPF' ? 'CPF' : 'CNPJ';
  tipoEl.value = tipoFinal;

  btnCpf.classList.toggle('active', tipoFinal === 'CPF');
  btnCnpj.classList.toggle('active', tipoFinal === 'CNPJ');

  docEl.placeholder = tipoFinal === 'CPF' ? '000.000.000-00' : '00.000.000/0001-00';
  docEl.value = formatarDocumentoPorTipo(docEl.value, tipoFinal);
}

function aplicarMascarasClienteCampos() {
  const tipoEl = document.getElementById('cli-tipo');
  const docEl = document.getElementById('cli-doc');
  const telEl = document.getElementById('cli-tel');

  if (!tipoEl || !docEl || !telEl) return;

  const atualizarDocumento = () => {
    const tipo = tipoEl.value === 'CPF' ? 'CPF' : 'CNPJ';
    setClienteDocType(tipo);
  };

  const atualizarTelefone = () => {
    telEl.value = formatarTelefoneBr(telEl.value);
  };

  atualizarDocumento();
  atualizarTelefone();

  if (!docEl.dataset.maskBound) {
    docEl.addEventListener('input', atualizarDocumento);
    docEl.addEventListener('blur', atualizarDocumento);
    docEl.dataset.maskBound = '1';
  }

  if (!telEl.dataset.maskBound) {
    telEl.addEventListener('input', atualizarTelefone);
    telEl.addEventListener('blur', atualizarTelefone);
    telEl.dataset.maskBound = '1';
  }
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || '').trim());
}

async function resolverClienteId(valorSelecionado, selectId) {
  const valor = String(valorSelecionado || '').trim();
  if (!valor) return null;
  if (isUuid(valor)) return valor;

  const select = document.getElementById(selectId);
  const selectedOption = select?.selectedOptions?.[0];
  const nomeSelecionado = String(selectedOption?.textContent || '').trim();

  let chaveLocal = '';
  if (valor.startsWith('local:')) {
    try {
      chaveLocal = decodeURIComponent(valor.slice(6));
    } catch {
      chaveLocal = valor.slice(6);
    }
  }

  const docRef = String(chaveLocal || '').replace(/\D/g, '');
  const nomeRef = String(nomeSelecionado || chaveLocal || '').trim().toLowerCase();

  if (nomeRef && Array.isArray(obras)) {
    const fromObras = obras.find((item) => {
      const nomeObra = String(item.client || '').trim().toLowerCase();
      return nomeObra === nomeRef && isUuid(item.clientId);
    });
    if (fromObras?.clientId) return fromObras.clientId;
  }

  try {
    const { data, error } = await db.from('clientes').select('id, nome, documento');
    if (error || !Array.isArray(data)) return null;

    const encontrado = data.find((item) => {
      const docItem = String(item.documento || '').replace(/\D/g, '');
      const nomeItem = String(item.nome || '').trim().toLowerCase();
      if (docRef && docItem && docRef === docItem) return true;
      if (nomeRef && nomeItem && nomeRef === nomeItem) return true;
      return false;
    });

    if (encontrado?.id) return encontrado.id;

    // Se vier de fallback local, tenta criar o cliente no banco para obter UUID.
    if (valor.startsWith('local:')) {
      const nomeNovo = nomeSelecionado || (chaveLocal && !docRef ? chaveLocal : 'Cliente sem nome');
      const docNovo = docRef ? chaveLocal : null;
      const tipoDocumento = docRef.length === 11 ? 'CPF' : docRef.length === 14 ? 'CNPJ' : null;

      const payload = {
        nome: nomeNovo,
        documento: docNovo,
        tipo_documento: tipoDocumento,
        telefone: null,
        email: null,
        status: 'ativo'
      };

      const { data: created, error: createError } = await db
        .from('clientes')
        .insert(payload)
        .select('id')
        .single();

      if (!createError && created?.id) {
        return created.id;
      }
    }

    return null;
  } catch {
    return null;
  }
}

function adicionarClienteNoMapa(mapa, registro) {
  if (!registro) return;

  const nome = String(registro.nome || registro.name || '').trim();
  if (!nome) return;

  const doc = String(registro.documento || registro.doc || '').trim();
  const telefone = String(registro.telefone || registro.tel || '').trim();
  const docKey = doc ? doc.replace(/\D/g, '') : '';
  const nomeKey = nome.toLowerCase();
  const key = registro.id ? `id:${registro.id}` : docKey || nomeKey;

  if (mapa.has(key)) return;

  mapa.set(key, {
    id: registro.id || null,
    nome,
    doc,
    telefone
  });
}

function parseCurrencyTextToNumber(text) {
  if (!text) return 0;
  const normalized = String(text).replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '');
  return Number(normalized) || 0;
}

function adicionarOrcamentoNoMapa(mapa, registro) {
  if (!registro) return;

  const code = String(registro.codigo || registro.code || '').trim();
  if (!code || mapa.has(code)) return;

  const client = String(registro.clientes?.nome || registro.cliente_nome_avulso || registro.pendingClientName || registro.client || '').trim();
  const desc = String(registro.descricao || registro.desc || '').trim();
  const status = String(registro.status || 'pendente').trim();
  const value = typeof registro.valor === 'number'
    ? registro.valor
    : parseCurrencyTextToNumber(registro.valor);

  mapa.set(code, {
    id: registro.id || null,
    code,
    clientId: registro.cliente_id || registro.clientId || null,
    client,
    desc,
    value,
    status
  });
}

async function obterOrcamentosParaSelect() {
  const mapa = new Map();

  try {
    const { data } = await db.from('orcamentos').select('id, codigo, descricao, valor, status, cliente_id, cliente_nome_avulso, clientes(nome)').order('created_at', { ascending: false });
    if (Array.isArray(data)) {
      data.forEach((o) => adicionarOrcamentoNoMapa(mapa, o));
    }
  } catch {
    // Ignora falha no banco e usa fallback local.
  }

  if (Array.isArray(orcamentos)) {
    orcamentos.forEach((o) => adicionarOrcamentoNoMapa(mapa, o));
  }

  return Array.from(mapa.values());
}

async function carregarOrcamentosNoSelect(selectId) {
  const sel = document.getElementById(selectId);
  if (!sel) return;

  const lista = await obterOrcamentosParaSelect();

  sel.innerHTML = '<option value="">Selecione um orçamento</option>';
  lista.forEach((o) => {
    const value = o.id || `local-orc:${encodeURIComponent(o.code)}`;
    const valorFmt = Number(o.value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    sel.innerHTML += `<option value="${value}" data-code="${escapeHtml(o.code)}" data-client="${escapeHtml(o.client)}" data-client-id="${escapeHtml(o.clientId || '')}" data-valor="${escapeHtml(o.value || 0)}" data-desc="${escapeHtml(o.desc || '')}">${escapeHtml(o.code)} — ${escapeHtml(o.client || 'Cliente não informado')} — ${valorFmt}</option>`;
  });
}

function onObraOrcamentoChange() {
  const select = document.getElementById('obra-orcamento-id');
  const clientInput = document.getElementById('obra-cliente-nome');
  const titleInput = document.getElementById('obra-nome');
  const valueInput = document.getElementById('obra-valor');
  if (!select || !clientInput) return;

  const selected = select.selectedOptions?.[0];
  if (!selected || !selected.value) {
    clientInput.value = '';
    return;
  }

  const clientName = selected.getAttribute('data-client') || '';
  const desc = selected.getAttribute('data-desc') || '';
  const valor = Number(selected.getAttribute('data-valor') || 0);

  clientInput.value = clientName;
  if (titleInput && !titleInput.value.trim() && desc) {
    titleInput.value = desc;
  }
  if (valueInput && (!valueInput.value || parseMoeda(valueInput.value) === 0) && valor > 0) {
    valueInput.value = valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
}

async function obterClientesParaSelect() {
  const mapa = new Map();

  if (!hasModulePermission('clientes') && (
    hasModulePermission('obras')
    || hasModulePermission('orcamentos')
    || hasModulePermission('financeiro')
  )) {
    const { data, error } = await db.rpc('app_client_options');
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('O servidor retornou uma lista de clientes inválida.');
    data.forEach((client) => adicionarClienteNoMapa(mapa, client));
    const relatedModuleOptions = Array.from(mapa.values()).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    window._orcamentoClienteOptionsCache = relatedModuleOptions;
    return relatedModuleOptions;
  }

  try {
    const { data } = await db.from('clientes').select('id, nome, documento, telefone').order('nome');
    if (Array.isArray(data)) {
      data.forEach((c) => adicionarClienteNoMapa(mapa, c));
    }
  } catch {
    // Ignora falha do banco e usa fallback local.
  }

  if (Array.isArray(clientes)) {
    clientes.forEach((c) => adicionarClienteNoMapa(mapa, c));
  }

  lerClientesDemoLocal().forEach((c) => adicionarClienteNoMapa(mapa, c));

  const lista = Array.from(mapa.values()).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  window._orcamentoClienteOptionsCache = lista;
  return lista;
}

// Preenche o <select> de clientes em um modal com banco + fallback local
async function carregarClientesNoSelect(selectId) {
  const sel = document.getElementById(selectId);
  if (!sel) return;

  const lista = await obterClientesParaSelect();

  sel.innerHTML = '<option value="">Selecione um cliente</option>';
  lista.forEach((c) => {
    const value = c.id || `local:${encodeURIComponent(c.doc || c.nome)}`;
    sel.innerHTML += `<option value="${escapeHtml(value)}">${escapeHtml(c.nome)}</option>`;
  });

  if (selectId === 'orc-cliente-id' && typeof renderOrcamentoClienteResults === 'function') {
    renderOrcamentoClienteResults(document.getElementById('orc-cliente-search')?.value || '');
  }
}

function getOrcamentoClienteElements() {
  return {
    select: document.getElementById('orc-cliente-id'),
    search: document.getElementById('orc-cliente-search'),
    results: document.getElementById('orc-cliente-results'),
    feedback: document.getElementById('orc-cliente-feedback'),
    mode: document.getElementById('orc-cliente-mode')
  };
}

function setOrcamentoClienteFeedback(message, kind = 'default') {
  const { feedback } = getOrcamentoClienteElements();
  if (!feedback) return;
  feedback.textContent = message;
  feedback.classList.remove('is-pending', 'is-selected', 'is-ready');
  if (kind === 'pending' || kind === 'selected' || kind === 'ready') {
    feedback.classList.add(`is-${kind}`);
  }
}

function setOrcamentoClienteMode(mode) {
  const { mode: modeEl } = getOrcamentoClienteElements();
  if (modeEl) modeEl.value = mode;
  window._orcamentoClienteContext.mode = mode;
}

function setOrcamentoClienteSelection(value, nome, options = {}) {
  const { select, search } = getOrcamentoClienteElements();
  if (select) select.value = value || '';
  if (search) search.value = nome || '';
  setOrcamentoClienteMode(options.mode || 'selected');
  setOrcamentoClienteFeedback(`Cliente selecionado: ${nome || '—'}.`, 'selected');
  renderOrcamentoClienteResults(nome || '');
}

function clearOrcamentoClienteSelection() {
  const { select, search } = getOrcamentoClienteElements();
  if (select) select.value = '';
  if (search) search.value = '';
  setOrcamentoClienteMode('selected');
  setOrcamentoClienteFeedback('Pesquise, selecione ou cadastre um cliente sem sair do orçamento.');
  renderOrcamentoClienteResults('');
}

function renderOrcamentoClienteResults(query = '') {
  const { results, select, search, mode } = getOrcamentoClienteElements();
  if (!results) return;

  const term = String(query || search?.value || '').trim().toLowerCase();
  const termDigits = term.replace(/\D/g, '');
  const lista = Array.isArray(window._orcamentoClienteOptionsCache) ? window._orcamentoClienteOptionsCache : [];
  const currentValue = String(select?.value || '');
  const currentMode = String(mode?.value || 'selected');
  const filtered = term
    ? lista.filter((item) => {
        const nome = String(item.nome || '').toLowerCase();
        const doc = String(item.doc || '').toLowerCase();
        const docDigits = String(item.doc || '').replace(/\D/g, '');
        const telefone = String(item.telefone || '').toLowerCase();
        const telefoneDigits = String(item.telefone || '').replace(/\D/g, '');
        return nome.includes(term)
          || doc.includes(term)
          || telefone.includes(term)
          || (termDigits && (docDigits.includes(termDigits) || telefoneDigits.includes(termDigits)));
      })
    : lista.slice(0, 8);

  if (filtered.length === 0) {
    results.innerHTML = `<div class="inline-client-empty">${term ? 'Nenhum cliente encontrado. Cadastre agora ou continue sem interromper o orçamento.' : 'Comece digitando para buscar um cliente.'}</div>`;
    if (currentMode !== ORCAMENTO_STATUS_CLIENTE_PENDENTE && currentMode !== 'pending') {
      setOrcamentoClienteFeedback(term ? 'Nenhum cliente encontrado. Você pode cadastrar um novo cliente agora.' : 'Pesquise, selecione ou cadastre um cliente sem sair do orçamento.');
    }
    return;
  }

  results.innerHTML = filtered.map((item) => {
    const value = item.id || `local:${encodeURIComponent(item.doc || item.nome)}`;
    const selectedClass = currentMode === 'selected' && value === currentValue ? ' active' : '';
    const initials = String(item.nome || 'CL').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || 'CL';
    const selectedState = selectedClass ? '<span class="inline-client-result-state">Cliente selecionado <i class="ti ti-circle-check"></i></span>' : '<i class="ti ti-arrow-up-right" aria-hidden="true"></i>';
    return `
      <button class="inline-client-result${selectedClass}" type="button" onclick="selectOrcamentoCliente(${escapeHtml(JSON.stringify(String(value)))}, ${escapeHtml(JSON.stringify(String(item.nome || '')))})">
        <span class="inline-client-result-info">
          <span class="inline-client-result-avatar"><i class="ti ti-user"></i></span>
          <span class="inline-client-result-main">
            <span class="inline-client-result-name">${escapeHtml(item.nome)}</span>
            <span class="inline-client-result-meta">${escapeHtml(item.doc || item.telefone || 'Cliente sem documento informado')}</span>
          </span>
        </span>
        ${selectedState}
      </button>
    `;
  }).join('');
}

function onOrcamentoClienteSearchInput() {
  const { select, search } = getOrcamentoClienteElements();
  if (select) select.value = '';
  setOrcamentoClienteMode('selected');
  renderOrcamentoClienteResults(search?.value || '');
}

function onOrcamentoClienteSearchFocus() {
  renderOrcamentoClienteResults(document.getElementById('orc-cliente-search')?.value || '');
}

function selectOrcamentoCliente(value, nome) {
  setOrcamentoClienteSelection(value, nome, { mode: 'selected' });
}

function continueOrcamentoSemCliente() {
  const { select, search } = getOrcamentoClienteElements();
  const nome = String(search?.value || '').trim();
  if (!nome) {
    setOrcamentoClienteMode('selected');
    setOrcamentoClienteFeedback('Informe o nome do cliente para continuar sem cadastro.', 'pending');
    showToast('Informe ao menos o nome do cliente antes de continuar sem cadastro.', 'warning');
    if (search) search.focus();
    return;
  }

  if (select) select.value = '';
  setOrcamentoClienteMode(ORCAMENTO_STATUS_CLIENTE_PENDENTE);
  setOrcamentoClienteFeedback(
    `Pronto para prosseguir: ${nome}. O vínculo completo do cadastro pode ser feito depois.`,
    'ready'
  );
  renderOrcamentoClienteResults(nome);
}

function resetClienteRapidoOrcamentoModal() {
  const nomeSeed = document.getElementById('orc-cliente-search')?.value?.trim() || '';
  const ids = ['orc-cli-nome', 'orc-cli-tel', 'orc-cli-doc', 'orc-cli-email', 'orc-cli-endereco', 'orc-cli-observacoes'];
  ids.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = id === 'orc-cli-nome' ? nomeSeed : '';
  });
  const tipo = document.getElementById('orc-cli-tipo');
  if (tipo) tipo.value = '';
}

function bindClienteRapidoOrcamentoMasks() {
  const docEl = document.getElementById('orc-cli-doc');
  const tipoEl = document.getElementById('orc-cli-tipo');
  const telEl = document.getElementById('orc-cli-tel');
  if (!docEl || !tipoEl || !telEl) return;

  const updateDoc = () => {
    const tipo = String(tipoEl.value || '');
    if (!tipo) return;
    docEl.placeholder = tipo === 'CPF' ? '000.000.000-00' : '00.000.000/0001-00';
    docEl.value = formatarDocumentoPorTipo(docEl.value, tipo);
  };
  const updateTel = () => {
    telEl.value = formatarTelefoneBr(telEl.value);
  };

  if (!docEl.dataset.maskBoundQuick) {
    docEl.addEventListener('input', updateDoc);
    docEl.addEventListener('blur', updateDoc);
    docEl.dataset.maskBoundQuick = '1';
  }
  if (!tipoEl.dataset.maskBoundQuick) {
    tipoEl.addEventListener('change', updateDoc);
    tipoEl.dataset.maskBoundQuick = '1';
  }
  if (!telEl.dataset.maskBoundQuick) {
    telEl.addEventListener('input', updateTel);
    telEl.addEventListener('blur', updateTel);
    telEl.dataset.maskBoundQuick = '1';
  }

  updateDoc();
  updateTel();
}

function openQuickClienteFromOrcamento() {
  window._orcamentoClienteContext = {
    returnFocusId: 'orc-cliente-search',
    mode: String(document.getElementById('orc-cliente-mode')?.value || 'selected')
  };
  openModal('modal-orc-cliente-rapido');
  resetClienteRapidoOrcamentoModal();
  bindClienteRapidoOrcamentoMasks();
}

async function salvarClienteRapidoOrcamento() {
  if (!requireModulePermission('clientes', 'create', 'cadastrar clientes')) return;
  const nome = document.getElementById('orc-cli-nome')?.value?.trim() || '';
  const tel = document.getElementById('orc-cli-tel')?.value?.trim() || '';
  const tipoSelecionado = document.getElementById('orc-cli-tipo')?.value || '';
  const doc = document.getElementById('orc-cli-doc')?.value?.trim() || '';
  const email = document.getElementById('orc-cli-email')?.value?.trim() || '';
  const endereco = document.getElementById('orc-cli-endereco')?.value?.trim() || '';
  const observacoes = document.getElementById('orc-cli-observacoes')?.value?.trim() || '';

  if (!nome) {
    showFieldError('orc-cli-nome', 'Informe o nome do cliente.');
    return;
  }
  if (!tel) {
    showFieldError('orc-cli-tel', 'Informe o telefone do cliente.');
    return;
  }

  const telDigits = somenteDigitos(tel);
  if (telDigits.length < 10 || telDigits.length > 11) {
    showFieldError('orc-cli-tel', 'Telefone inválido. Use DDD + número.');
    return;
  }

  const docDigits = somenteDigitos(doc);
  let tipoDocumento = tipoSelecionado;
  if (docDigits) {
    if (!tipoDocumento) {
      tipoDocumento = docDigits.length === 11 ? 'CPF' : docDigits.length === 14 ? 'CNPJ' : '';
    }
    if (!tipoDocumento || (tipoDocumento === 'CPF' && docDigits.length !== 11) || (tipoDocumento === 'CNPJ' && docDigits.length !== 14)) {
      showFieldError('orc-cli-doc', 'Documento inválido. Use um CPF com 11 dígitos ou CNPJ com 14 dígitos.');
      return;
    }
  }

  if (email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      showFieldError('orc-cli-email', 'E-mail inválido. Verifique o formato informado.');
      return;
    }
  }

  const payload = {
    nome,
    tipo: tipoDocumento || null,
    doc: doc || null,
    tel,
    email,
    endereco,
    observacoes,
    status: 'ativo'
  };

  const hasSupabaseSession = await hasAuthenticatedSupabaseSession();
  const isLocalNoSessionFallback = isLocalSessionlessMode(hasSupabaseSession);
  const isAdminLocalFallback = typeof isLocalHost === 'function'
    && isLocalHost()
    && typeof isLocalAdminSession === 'function'
    && isLocalAdminSession()
    && !hasSupabaseSession;
  const isOrcamentoLocalFallback = isAdminLocalFallback || isLocalNoSessionFallback;

  let clienteSalvo = null;
  let error = null;

  if (isOrcamentoLocalFallback) {
    clienteSalvo = salvarClienteEmModoLocal(payload);
  } else {
    const result = await db.from('clientes').insert({
      nome,
      tipo_documento: tipoDocumento || null,
      documento: doc || null,
      telefone: tel || null,
      email: email || null,
      endereco: endereco || null,
      observacoes: observacoes || null,
      status: 'ativo'
    }).select('id, nome, documento, telefone, email, tipo_documento, status').single();

    clienteSalvo = result.data || null;
    error = result.error || null;
  }

  if (error) {
    if (error.code === '23505') {
      showToast('Já existe um cliente com esse documento.', 'warning');
    } else {
      showToast(`Erro ao salvar cliente: ${friendlyErrorMessage(error)}`, 'error');
    }
    return;
  }

  syncClienteUiList({
    id: clienteSalvo?.id || null,
    nome: clienteSalvo?.nome || nome,
    tipo: clienteSalvo?.tipo_documento || tipoDocumento || '',
    doc: clienteSalvo?.documento || clienteSalvo?.doc || doc,
    tel: clienteSalvo?.telefone || tel,
    email: clienteSalvo?.email || email,
    status: clienteSalvo?.status || 'ativo'
  });

  if (typeof populateClientes === 'function') {
    populateClientes();
  } else if (typeof applyClientesFilters === 'function') {
    applyClientesFilters();
  }

  await carregarClientesNoSelect('orc-cliente-id');
  const clienteValue = clienteSalvo?.id || `local:${encodeURIComponent(clienteSalvo?.documento || clienteSalvo?.doc || clienteSalvo?.nome || nome)}`;
  const clienteNome = clienteSalvo?.nome || nome;
  setOrcamentoClienteSelection(clienteValue, clienteNome, { mode: 'selected' });
  closeModal('modal-orc-cliente-rapido');

  const returnFocus = document.getElementById(window._orcamentoClienteContext?.returnFocusId || 'orc-cliente-search');
  if (returnFocus) returnFocus.focus();

  showToast(`Cliente ${clienteNome} cadastrado e selecionado no orçamento.`, 'success');
}

function resetObraModal() {
  const title = document.querySelector('#modal-nova-obra .modal-title');
  const btnSalvar = document.getElementById('btn-salvar-obra');
  const editId = document.getElementById('obra-edit-id');
  const editClientId = document.getElementById('obra-edit-client-id');

  if (title) {
    title.innerHTML = '<i class="ti ti-building-factory-2" style="margin-right:8px;color:var(--petrol-light)"></i>Nova Obra';
  }
  if (btnSalvar) {
    btnSalvar.innerHTML = '<i class="ti ti-check"></i>Criar Obra';
  }
  if (editId) editId.value = '';
  if (editClientId) editClientId.value = '';

  ['obra-codigo', 'obra-nome', 'obra-responsavel', 'obra-localizacao', 'obra-prazo', 'obra-valor', 'obra-cliente-nome'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (id === 'obra-codigo') {
      el.value = 'OB-0032';
    } else {
      el.value = '';
    }
  });

  const orcSelect = document.getElementById('obra-orcamento-id');
  if (orcSelect) orcSelect.value = '';
}

async function openObraEdit(obraCode) {
  const code = String(obraCode || '').trim();
  if (!code) {
    showToast('Obra sem código para edição.', 'warning');
    return;
  }

  let obra = (Array.isArray(obras) ? obras : []).find((item) => String(item.code || '') === code) || null;

  if (!obra?.id) {
    try {
      const { data } = await db
        .from('obras')
        .select('id, codigo, nome, cliente_id, responsavel_nome, prazo, valor, status, localizacao, clientes(nome)')
        .eq('codigo', code)
        .single();
      if (data) {
        obra = {
          id: data.id || null,
          code: data.codigo,
          name: data.nome,
          clientId: data.cliente_id || null,
          client: data.clientes?.nome || '—',
          resp: data.responsavel_nome || '—',
          prazo: data.prazo || null,
          valor: Number(data.valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
          status: data.status || 'orcamento',
          location: data.localizacao || '—'
        };
      }
    } catch {
      // Usa fallback local abaixo.
    }
  }

  if (!obra) {
    showToast('Obra não encontrada para edição.', 'warning');
    return;
  }

  const editId = document.getElementById('obra-edit-id');
  const editClientId = document.getElementById('obra-edit-client-id');
  if (editId) editId.value = obra.id || '';
  if (editClientId) editClientId.value = obra.clientId || '';

  openModal('modal-nova-obra');

  const title = document.querySelector('#modal-nova-obra .modal-title');
  const btnSalvar = document.getElementById('btn-salvar-obra');
  const codigo = document.getElementById('obra-codigo');
  const nome = document.getElementById('obra-nome');
  const responsavel = document.getElementById('obra-responsavel');
  const localizacao = document.getElementById('obra-localizacao');
  const prazo = document.getElementById('obra-prazo');
  const valor = document.getElementById('obra-valor');
  const clienteNome = document.getElementById('obra-cliente-nome');
  const orcSelect = document.getElementById('obra-orcamento-id');

  if (title) {
    title.innerHTML = '<i class="ti ti-building-factory-2" style="margin-right:8px;color:var(--petrol-light)"></i>Editar Obra';
  }
  if (btnSalvar) {
    btnSalvar.innerHTML = '<i class="ti ti-device-floppy"></i>Salvar alterações';
  }
  if (codigo) codigo.value = obra.code || '—';
  if (nome) nome.value = obra.name || '';
  if (responsavel) responsavel.value = obra.resp && obra.resp !== '—' ? obra.resp : '';
  if (localizacao) localizacao.value = obra.location && obra.location !== '—' ? obra.location : '';
  if (prazo) prazo.value = obra.prazo ? String(obra.prazo).slice(0, 10) : '';
  if (valor) valor.value = obra.valor || '';
  if (clienteNome) clienteNome.value = obra.client || '';

  if (orcSelect) {
    const optionToSelect = Array.from(orcSelect.options || []).find((option) => {
      return String(option.getAttribute('data-client-id') || '') === String(obra.clientId || '');
    });

    if (optionToSelect) {
      orcSelect.value = optionToSelect.value;
      if (typeof onObraOrcamentoChange === 'function') onObraOrcamentoChange();
    }
  }
}

// Chama quando os modais de obra e orçamento forem abertos
document.addEventListener('DOMContentLoaded', () => {
  aplicarMascarasClienteCampos();
  resetOrcamentoModal();
  if (typeof refreshConfigDrivenSelects === 'function') refreshConfigDrivenSelects();

  // Pré-carrega quando a página termina de montar
  // (Os selects só ficam corretos depois do login, mas não tem problema)
  setTimeout(() => {
    carregarOrcamentosNoSelect('obra-orcamento-id');
    carregarClientesNoSelect('orc-cliente-id');
    carregarClientesNoSelect('fin-cliente-id');
  }, 1500);
});

// Observa quando um modal abre para recarregar os selects
const _openModalOriginal = window.openModal;
window.openModal = function(id) {
  _openModalOriginal(id);
  if (id === 'modal-nova-obra') {
    const obraEditId = document.getElementById('obra-edit-id');
    if (!obraEditId?.value) {
      resetObraModal();
    }
    carregarOrcamentosNoSelect('obra-orcamento-id');
    const clientName = document.getElementById('obra-cliente-nome');
    if (clientName) clientName.value = '';
  }
  if (id === 'modal-novo-orc')  carregarClientesNoSelect('orc-cliente-id');
  if (id === 'modal-novo-orc')  resetOrcamentoModal();
  if (id === 'modal-orc-cliente-rapido') {
    resetClienteRapidoOrcamentoModal();
    bindClienteRapidoOrcamentoMasks();
  }
  if (id === 'modal-lancamento') {
    carregarClientesNoSelect('fin-cliente-id');
    if (typeof carregarObrasNoSelectFinanceiro === 'function') carregarObrasNoSelectFinanceiro();
    if (typeof refreshConfigDrivenSelects === 'function') refreshConfigDrivenSelects();
    if (typeof resetLancamentoModal === 'function') resetLancamentoModal();
  }
  if (id === 'modal-novo-cliente') aplicarMascarasClienteCampos();
  if (id === 'modal-novo-membro') {
    if (typeof refreshConfigDrivenSelects === 'function') refreshConfigDrivenSelects();
    if (typeof resetNovoMembroModal === 'function') resetNovoMembroModal();
    if (typeof onEquipeAreaChange === 'function') {
      const area = document.getElementById('eq-area')?.value || 'obras';
      onEquipeAreaChange(area);
    }
  }
  if (id === 'modal-novo-item-estoque') {
    if (typeof refreshConfigDrivenSelects === 'function') refreshConfigDrivenSelects();
    if (typeof resetEstoqueDraftSession === 'function') resetEstoqueDraftSession();
  }
  if (id === 'modal-editar-item-estoque' && typeof refreshConfigDrivenSelects === 'function') refreshConfigDrivenSelects();
  if (id === 'modal-novo-fornecedor' && typeof refreshConfigDrivenSelects === 'function') refreshConfigDrivenSelects();
  if (id === 'modal-nova-entrada' && typeof populateEstoqueMaterialOptions === 'function') populateEstoqueMaterialOptions();
  if (id === 'modal-nova-entrada' && typeof resetEntradaEstoqueModal === 'function') resetEntradaEstoqueModal();
};


// -------------------------------------------------------------
//  SALVAR OBRA
// -------------------------------------------------------------
async function salvarObra() {
  const obraEditId    = document.getElementById('obra-edit-id')?.value?.trim() || '';
  if (!requireModulePermission('obras', obraEditId ? 'edit' : 'create', obraEditId ? 'editar obras' : 'criar obras')) return;
  const obraClientId  = document.getElementById('obra-edit-client-id')?.value?.trim() || '';
  const nome          = document.getElementById('obra-nome').value.trim();
  const orcamentoRaw  = document.getElementById('obra-orcamento-id').value;
  const orcamentoOpt  = document.getElementById('obra-orcamento-id').selectedOptions?.[0] || null;
  const responsavel   = document.getElementById('obra-responsavel').value.trim();
  const localizacao   = document.getElementById('obra-localizacao').value.trim();
  const prazo         = document.getElementById('obra-prazo').value || null;
  const valorRaw      = document.getElementById('obra-valor').value;
  const valor         = parseMoeda(valorRaw);

  if (!nome) { showFieldError('obra-nome', 'Informe o título da obra'); return; }
  if (!obraEditId && !orcamentoRaw) { showFieldError('obra-orcamento-id', 'Selecione um orçamento para criar a obra'); return; }

  const clienteRaw = orcamentoOpt?.getAttribute('data-client-id') || '';
  const clienteNome = orcamentoOpt?.getAttribute('data-client') || 'Cliente não informado';
  const clienteId = clienteRaw ? await resolverClienteId(clienteRaw, 'obra-orcamento-id') : obraClientId;
  const codigo = obraEditId ? (document.getElementById('obra-codigo')?.value?.trim() || '') : gerarCodigo('OB');
  const obraAnterior = obraEditId
    ? (Array.isArray(obras) ? obras : []).find((item) => String(item.id || '') === String(obraEditId)) || null
    : null;

  if (!clienteId) {
    showToast('Cliente sem ID válido no banco. Cadastro local está desativado.', 'warning');
    return;
  }

  let error = null;

  if (obraEditId) {
    const result = await db.from('obras').update({
      nome,
      cliente_id: clienteId,
      responsavel_nome: responsavel || null,
      localizacao: localizacao || null,
      prazo,
      valor
    }).eq('id', obraEditId);
    error = result.error || null;
  } else {
    const result = await db.from('obras').insert({
      codigo,
      nome,
      cliente_id: clienteId,
      responsavel_nome: responsavel || null,
      localizacao: localizacao || null,
      prazo,
      valor,
      status: 'orcamento'
    });
    error = result.error || null;
  }

  if (error) {
    console.error(error);
    showToast('Erro ao salvar obra: ' + friendlyErrorMessage(error), 'error');
    return;
  }

  showToast(obraEditId ? `Obra ${codigo} atualizada com sucesso!` : `Obra ${codigo} criada com sucesso!`, 'success');

  if (typeof addObraHistoryEvent === 'function') {
    if (obraEditId) {
      const mudancas = [];
      if (obraAnterior && String(obraAnterior.name || '') !== String(nome || '')) mudancas.push('nome');
      if (obraAnterior && String(obraAnterior.resp || '') !== String(responsavel || '')) mudancas.push('responsável');
      if (obraAnterior && String(obraAnterior.location || '') !== String(localizacao || '')) mudancas.push('localização');
      if (obraAnterior && String(obraAnterior.prazo || '') !== String(prazo || '')) mudancas.push('prazo');
      const descricaoMudanca = mudancas.length > 0 ? `Campos alterados: ${mudancas.join(', ')}.` : 'Dados gerais da obra atualizados.';
      addObraHistoryEvent(codigo, {
        type: 'obra_editada',
        title: 'Dados da obra atualizados',
        desc: descricaoMudanca,
        metadata: {
          before: {
            nome: obraAnterior?.name || null,
            responsavel: obraAnterior?.resp || null,
            localizacao: obraAnterior?.location || null,
            prazo: obraAnterior?.prazo || null,
            valor: obraAnterior?.valor || null
          },
          after: {
            nome,
            responsavel: responsavel || null,
            localizacao: localizacao || null,
            prazo: prazo || null,
            valor: valorRaw || null
          },
          changed_fields: mudancas
        }
      });
    } else {
      addObraHistoryEvent(codigo, {
        type: 'info',
        title: 'Obra criada',
        desc: `Obra cadastrada para o cliente ${clienteNome}.`,
        metadata: {
          after: {
            nome,
            responsavel: responsavel || null,
            localizacao: localizacao || null,
            prazo: prazo || null,
            valor: valorRaw || null,
            cliente_nome: clienteNome || null
          }
        }
      });
    }
  }

  closeModal('modal-nova-obra');

  // Limpa campos
  ['obra-nome', 'obra-responsavel', 'obra-localizacao', 'obra-prazo', 'obra-valor', 'obra-cliente-nome'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const orcSelect = document.getElementById('obra-orcamento-id');
  if (orcSelect) orcSelect.value = '';
  resetObraModal();

  // Recarrega a lista de obras da view atual
  const tbody = document.getElementById('obras-tbody');
  if (tbody) tbody.innerHTML = '';
  const kanban = document.getElementById('obras-kanban');
  if (kanban) kanban.innerHTML = '';
  await loadAllData();
  populateObras();

  if (window._currentObraCode && String(window._currentObraCode) === String(codigo) && typeof populateObraDetail === 'function') {
    populateObraDetail(codigo);
    applyObraDetailAccess();
  }
}


// -------------------------------------------------------------
//  SALVAR ORÇAMENTO
// -------------------------------------------------------------
async function salvarOrcamento() {
  const orcamentoEditId = document.getElementById('orc-edit-id')?.value?.trim() || '';
  if (!requireModulePermission('orcamentos', orcamentoEditId ? 'edit' : 'create', orcamentoEditId ? 'editar orcamentos' : 'criar orcamentos')) return;
  const clienteRaw = document.getElementById('orc-cliente-id')?.value || '';
  const clienteSearch = document.getElementById('orc-cliente-search')?.value?.trim() || '';
  const clienteMode = document.getElementById('orc-cliente-mode')?.value || 'selected';
  const descricao  = document.getElementById('orc-descricao').value.trim();
  const validade   = getValidadeAutomaticaIso();
  const calculation = typeof calcTotals === 'function' ? calcTotals() : null;
  if (!calculation) {
    showToast('Revise a margem, o desconto e o deslocamento antes de salvar.', 'warning');
    return;
  }
  const descontoInput = document.getElementById('modal-desconto');
  const deslocamentoInput = document.getElementById('modal-desloc');
  const legacyComponentsUnconfirmed = [descontoInput, deslocamentoInput]
    .some((input) => input?.dataset.legacyValueUnknown === 'true' && !String(input.value || '').trim());
  if (legacyComponentsUnconfirmed) {
    showToast('Informe desconto e deslocamento do orçamento antigo antes de salvar.', 'warning');
    return;
  }
  const margem = parseFloat(document.getElementById('modal-margem').value) || 0;
  const desconto = Number(document.getElementById('modal-desconto').value || 0);
  const deslocamento = Number(document.getElementById('modal-desloc').value || 0);
  const valor = calculation.total;

  if (!descricao) { showFieldError('orc-descricao', 'Informe a descrição do serviço'); return; }

  const linhas = [];
  document.querySelectorAll('#orc-modal-lines .budget-line').forEach(line => {
    const inputs = line.querySelectorAll('input');
    const desc  = inputs[0].value.trim();
    const qtd   = parseFloat(inputs[1].value) || 1;
    const unit  = (typeof parseMoedaDigitada === 'function')
      ? parseMoedaDigitada(inputs[2].value)
      : parseMoeda(inputs[2].value);
    if (desc) linhas.push({ descricao: desc, quantidade: qtd, valor_unitario: unit });
  });

  const hasSupabaseSession = await hasAuthenticatedSupabaseSession();
  const isLocalNoSessionFallback = isLocalSessionlessMode(hasSupabaseSession);
  const isAdminLocalFallback = typeof isLocalHost === 'function'
    && isLocalHost()
    && typeof isLocalAdminSession === 'function'
    && isLocalAdminSession()
    && !hasSupabaseSession;
  const isOrcamentoLocalFallback = isAdminLocalFallback || isLocalNoSessionFallback;

  let clienteId = null;
  let clienteNome = clienteSearch || 'Cliente não informado';
  let statusOrcamento = 'pendente';
  let clienteNomeAvulso = null;

  if (clienteMode === ORCAMENTO_STATUS_CLIENTE_PENDENTE) {
    statusOrcamento = ORCAMENTO_STATUS_CLIENTE_PENDENTE;
    clienteNomeAvulso = clienteSearch || 'Cadastro do cliente pendente';
    const clientePendente = await ensureClientePendenteVisivel(clienteNomeAvulso, {
      isAdminLocalFallback: isOrcamentoLocalFallback,
      hasSupabaseSession
    });
    if (clientePendente?.id) {
      clienteId = clientePendente.id;
    }
  } else {
    if (!clienteRaw) {
      showToast('Selecione um cliente ou marque o cadastro como pendente.', 'warning');
      return;
    }

    const selectedOption = document.getElementById('orc-cliente-id')?.selectedOptions?.[0] || null;
    clienteNome = selectedOption?.textContent?.trim() || clienteSearch || 'Cliente não informado';
    clienteId = await resolverClienteId(clienteRaw, 'orc-cliente-id');
    if (!clienteId) {
      if (!isOrcamentoLocalFallback) {
        showToast('Cliente sem ID válido no banco. Atualize o cadastro do cliente e tente novamente.', 'warning');
        return;
      }
    }
  }

  let orcData = null;
  let orcError = null;
  let codigo = '';

  if (isOrcamentoLocalFallback) {
    showToast('Salve o orçamento com sessão ativa para registrar no banco.', 'warning');
    return;
  }

  if (!isOrcamentoLocalFallback && orcamentoEditId) {
    const result = await db
      .from('orcamentos')
      .update({
        cliente_id: clienteId,
        cliente_nome_avulso: clienteNomeAvulso,
        descricao,
        valor: valor > 0 ? valor : 0,
        margem_percentual: margem,
        desconto,
        deslocamento,
        validade,
        status: statusOrcamento
      })
      .eq('id', orcamentoEditId)
      .select('id, codigo')
      .single();

    orcData = result.data;
    orcError = result.error;
    codigo = result.data?.codigo || '';
  } else if (!isOrcamentoLocalFallback) {
    codigo = gerarCodigo('ORC');
    const result = await db.from('orcamentos').insert({
      codigo,
      cliente_id: clienteId,
      cliente_nome_avulso: clienteNomeAvulso,
      descricao,
      valor: valor > 0 ? valor : 0,
      margem_percentual: margem,
      desconto,
      deslocamento,
      validade,
      status: statusOrcamento
    }).select('id, codigo').single();

    orcData = result.data;
    orcError = result.error;
    codigo = result.data?.codigo || codigo;
  }

  if (orcError) {
    console.error(orcError);
    showToast('Erro ao salvar orçamento: ' + friendlyErrorMessage(orcError), 'error');
    return;
  }

  if (!isOrcamentoLocalFallback && orcamentoEditId) {
    await db.from('orcamento_itens').delete().eq('orcamento_id', orcData.id);
  }

  if (!isOrcamentoLocalFallback && linhas.length > 0) {
    await db.from('orcamento_itens').insert(linhas.map((item) => ({ ...item, orcamento_id: orcData.id })));
  }

  showToast(orcamentoEditId ? `Orçamento ${codigo} atualizado!` : `Orçamento ${codigo} criado!`, 'success');
  closeModal('modal-novo-orc');

  // Limpa campos e recarrega lista
  resetOrcamentoModal();

  const orcTbody = document.getElementById('orc-tbody');
  if (orcTbody) orcTbody.innerHTML = '';
  if (!isOrcamentoLocalFallback) {
    await loadAllData();
  } else if (typeof populateClientes === 'function') {
    populateClientes();
  }
  populateOrc();
  if (typeof populateClientes === 'function') populateClientes();
  if (typeof updateDashboardOperationalStats === 'function') updateDashboardOperationalStats();
}


// -------------------------------------------------------------
//  SALVAR CLIENTE
// -------------------------------------------------------------
async function salvarCliente() {
  const nome  = document.getElementById('cli-nome').value.trim();
  const tipo  = document.getElementById('cli-tipo').value;
  const doc   = document.getElementById('cli-doc').value.trim();
  const tel   = document.getElementById('cli-tel').value.trim();
  const email = document.getElementById('cli-email').value.trim();
  const editDoc = document.getElementById('cli-edit-doc')?.value?.trim() || '';
  const editId = document.getElementById('cli-edit-id')?.value?.trim() || '';
  const isEditMode = !!editId || !!editDoc;
  if (!requireModulePermission('clientes', isEditMode ? 'edit' : 'create', isEditMode ? 'editar clientes' : 'criar clientes')) return;

  if (!nome) { showFieldError('cli-nome', 'Informe o nome do cliente'); return; }
  if (!doc)  { showFieldError('cli-doc', 'Informe o CPF ou CNPJ'); return; }
  if (!tel)  { showFieldError('cli-tel', 'Informe o telefone do cliente'); return; }
  if (!email) { showFieldError('cli-email', 'Informe o e-mail do cliente'); return; }

  const docDigits = String(doc).replace(/\D/g, '');
  if (tipo === 'CPF' && docDigits.length !== 11) {
    showFieldError('cli-doc', 'CPF inválido. Informe os 11 dígitos.');
    return;
  }
  if (tipo === 'CNPJ' && docDigits.length !== 14) {
    showFieldError('cli-doc', 'CNPJ inválido. Informe os 14 dígitos.');
    return;
  }

  const telDigits = String(tel).replace(/\D/g, '');
  if (telDigits.length < 10 || telDigits.length > 11) {
    showFieldError('cli-tel', 'Telefone inválido. Use DDD + número (10 ou 11 dígitos).');
    return;
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    showFieldError('cli-email', 'E-mail inválido. Verifique o formato informado.');
    return;
  }

  let hasSupabaseSession = false;
  try {
    const { data } = await db.auth.getSession();
    hasSupabaseSession = !!data?.session;
  } catch {
    hasSupabaseSession = false;
  }

  const isAdminLocalFallback = typeof isLocalHost === 'function'
    && isLocalHost()
    && typeof isLocalAdminSession === 'function'
    && isLocalAdminSession()
    && !hasSupabaseSession;

  let error = null;

  if (isEditMode) {
    const clienteAtual = editId
      ? (Array.isArray(clientes) ? clientes.find((cliente) => String(cliente.id || '') === editId) : null)
      : (typeof findClienteByDoc === 'function' ? findClienteByDoc(editDoc) : null);
    const clienteId = editId || clienteAtual?.id || null;

    if (!clienteAtual && !clienteId) {
      showToast('Não foi possível localizar o cliente que está sendo editado.', 'error');
      return;
    }

    if (isAdminLocalFallback) {
      salvarClienteEmModoLocal({ nome, tipo, doc, tel, email, status: 'ativo', id: clienteId });
    } else if (clienteId) {
      const result = await db.from('clientes').update({
        nome,
        tipo_documento: tipo,
        documento: doc,
        telefone: tel || null,
        email: email || null
      }).eq('id', clienteId);
      error = result.error || null;
    } else {
      const docOld = String(editDoc || '').replace(/\D/g, '');
      const index = clientes.findIndex((c) => String(c.doc || '').replace(/\D/g, '') === docOld);
      if (index >= 0) {
        clientes[index] = {
          ...clientes[index],
          name: nome,
          tipo,
          doc,
          tel: tel || '—',
          email: email || clientes[index].email || ''
        };
      }
    }
  } else {
    if (isAdminLocalFallback) {
      salvarClienteEmModoLocal({ nome, tipo, doc, tel, email, status: 'ativo' });
    } else {
      const result = await db.from('clientes').insert({
        nome,
        tipo_documento: tipo,
        documento: doc,
        telefone: tel || null,
        email: email || null,
        status: 'ativo'
      });
      error = result.error || null;
    }
  }

  if (error && isAdminLocalFallback && isErroPermissao(error)) {
    error = null;
    salvarClienteEmModoLocal({ nome, tipo, doc, tel, email, status: 'ativo' });
  }

  if (error) {
    if (error.code === '23505') {
      showToast('Já existe um cliente com este CPF/CNPJ', 'warning');
    } else {
      showToast('Erro ao salvar cliente: ' + friendlyErrorMessage(error), 'error');
    }
    return;
  }

  if (!isAdminLocalFallback) {
    salvarEmailClientePorDoc(doc, email);
  }

  showToast(isEditMode ? `${nome} atualizado com sucesso!` : `${nome} cadastrado com sucesso!`, 'success');
  closeModal('modal-novo-cliente');

  // Limpa campos
  ['cli-nome', 'cli-doc', 'cli-tel', 'cli-email'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });

  // Recarrega lista de clientes
  const cliTbody = document.getElementById('cli-tbody');
  if (cliTbody) cliTbody.innerHTML = '';
  if (isAdminLocalFallback) {
    if (typeof updateClientesSummary === 'function') updateClientesSummary();
    populateClientes();
  } else {
    await loadAllData();
    populateClientes();
  }

  // Atualiza os selects de cliente nos modais
  carregarOrcamentosNoSelect('obra-orcamento-id');
  carregarClientesNoSelect('orc-cliente-id');
}

async function toggleClienteStatus(source = 'edit') {
  if (!requireModulePermission('clientes', 'edit', 'alterar clientes')) return;
  const isDetailMode = String(source || '').toLowerCase() === 'detail';
  const clienteIdInput = isDetailMode
    ? document.getElementById('cliente-detail-id-value')?.value?.trim() || ''
    : document.getElementById('cli-edit-id')?.value?.trim() || '';
  const editDoc = isDetailMode
    ? document.getElementById('cliente-detail-doc-value')?.value?.trim() || ''
    : document.getElementById('cli-edit-doc')?.value?.trim() || '';
  const clienteRef = clienteIdInput || editDoc;
  const statusInput = isDetailMode
    ? document.getElementById('cliente-detail-status-value')
    : document.getElementById('cli-current-status');
  const toggleBtn = isDetailMode
    ? document.getElementById('btn-toggle-cliente-status-detail')
    : document.getElementById('btn-toggle-cliente-status');
  const detailBadge = document.getElementById('cliente-detail-status');

  if (!clienteRef) {
    showToast(isDetailMode ? 'Abra um cliente em detalhe para alterar o status.' : 'Abra um cliente em modo edição para alterar o status.', 'warning');
    return;
  }

  const clienteAtual = typeof findClienteByReference === 'function'
    ? findClienteByReference(clienteRef)
    : (typeof findClienteByDoc === 'function' ? findClienteByDoc(editDoc) : null);
  if (!clienteAtual) {
    showToast('Cliente não encontrado para atualizar status.', 'warning');
    return;
  }

  const statusAtual = String(statusInput?.value || clienteAtual.status || 'ativo').toLowerCase() === 'inativo'
    ? 'inativo'
    : 'ativo';
  const novoStatus = statusAtual === 'ativo' ? 'inativo' : 'ativo';

  let error = null;
  const clienteId = String(clienteAtual.id || '').trim();
  const clienteEhLocal = !clienteId || !isValidUuid(clienteId);
  const hasSupabaseSession = await hasAuthenticatedSupabaseSession();
  const isLocalFallback = isLocalSessionlessMode(hasSupabaseSession)
    || (typeof isLocalHost === 'function' && isLocalHost() && typeof isLocalAdminSession === 'function' && isLocalAdminSession() && !hasSupabaseSession);

  if (!clienteEhLocal && clienteId) {
    const result = await db
      .from('clientes')
      .update({ status: novoStatus })
      .eq('id', clienteId);
    error = result.error || null;
  } else {
    const docRef = String(editDoc || '').replace(/\D/g, '');
    const index = clienteId
      ? clientes.findIndex((c) => String(c.id || '') === clienteId)
      : clientes.findIndex((c) => String(c.doc || '').replace(/\D/g, '') === docRef);
    if (index >= 0) {
      clientes[index] = { ...clientes[index], status: novoStatus };
    }

    if (isLocalFallback) {
      const localList = lerClientesDemoLocal();
      const localIndex = localList.findIndex((item) => {
        if (clienteId) return String(item.id || '') === clienteId;
        const itemDoc = String(item.documento || '').replace(/\D/g, '');
        return !!itemDoc && itemDoc === docRef;
      });
      if (localIndex >= 0) {
        localList[localIndex] = { ...localList[localIndex], status: novoStatus };
        salvarClientesDemoLocal(localList);
      }
    }
  }

  if (error) {
    showToast('Erro ao alterar status do cliente: ' + friendlyErrorMessage(error), 'error');
    return;
  }

  if (statusInput) statusInput.value = novoStatus;
  if (toggleBtn) {
    toggleBtn.innerHTML = novoStatus === 'ativo'
      ? '<i class="ti ti-user-x"></i>Inativar cliente'
      : '<i class="ti ti-user-check"></i>Ativar cliente';
  }
  if (isDetailMode && detailBadge) {
    detailBadge.innerHTML = statusBadge(novoStatus);
  }

  showToast(`Cliente ${novoStatus === 'ativo' ? 'ativado' : 'inativado'} com sucesso!`, 'success');

  const cliTbody = document.getElementById('cli-tbody');
  if (cliTbody) cliTbody.innerHTML = '';
  await loadAllData();
  populateClientes();

  carregarOrcamentosNoSelect('obra-orcamento-id');
  carregarClientesNoSelect('orc-cliente-id');
}

async function toggleOrcamentoStatus() {
  if (!requireModulePermission('orcamentos', 'edit', 'alterar orcamentos')) return;
  const orcamentoId = document.getElementById('orc-detail-id')?.value?.trim() || '';
  const statusInput = document.getElementById('orc-detail-status-value');
  const toggleBtn = document.getElementById('btn-toggle-orc-status');
  const detailBadge = document.getElementById('orc-detail-status');

  if (!orcamentoId) {
    showToast('Abra um orçamento em detalhe para alterar o status.', 'warning');
    return;
  }

  const orcamentoAtual = (Array.isArray(orcamentos) ? orcamentos : []).find((o) => String(o.id || '') === String(orcamentoId || '')) || null;
  if (!orcamentoAtual) {
    showToast('Orçamento não encontrado para atualizar status.', 'warning');
    return;
  }

  const statusAtual = String(statusInput?.value || orcamentoAtual.status || 'pendente').toLowerCase();
  const novoStatus = statusAtual === 'pendente'
    ? 'aprovado'
    : statusAtual === 'aprovado'
      ? 'reprovado'
      : 'pendente';

  let error = null;
  if (orcamentoAtual.id) {
    const result = await db
      .from('orcamentos')
      .update({ status: novoStatus })
      .eq('id', orcamentoAtual.id);
    error = result.error || null;
  } else {
    const idx = orcamentos.findIndex((o) => String(o.id || '') === String(orcamentoId || ''));
    if (idx >= 0) {
      orcamentos[idx] = { ...orcamentos[idx], status: novoStatus };
    }
  }

  if (error) {
    showToast('Erro ao alterar status do orçamento: ' + friendlyErrorMessage(error), 'error');
    return;
  }

  if (statusInput) statusInput.value = novoStatus;
  if (detailBadge) {
    detailBadge.innerHTML = statusBadge(novoStatus);
  }
  if (toggleBtn) {
    toggleBtn.innerHTML = novoStatus === 'aprovado'
      ? '<i class="ti ti-toggle-right"></i>Reprovar orçamento'
      : novoStatus === 'reprovado'
        ? '<i class="ti ti-toggle-right"></i>Reabrir orçamento'
        : '<i class="ti ti-toggle-right"></i>Aprovar orçamento';
  }

  showToast(`Orçamento ${novoStatus === 'aprovado' ? 'aprovado' : novoStatus === 'reprovado' ? 'reprovado' : 'reaberto'} com sucesso!`, 'success');

  const orcTbody = document.getElementById('orc-tbody');
  if (orcTbody) orcTbody.innerHTML = '';
  await loadAllData();
  populateOrc();
}

// Evita envio duplicado: enquanto uma ação de salvar estiver em andamento,
// novos cliques são ignorados e o botão que a disparou fica desabilitado.
(function guardSaveActions() {
  const actionNames = [
    'salvarObra', 'salvarOrcamento', 'salvarCliente', 'salvarClienteRapidoOrcamento',
    'salvarLancamentoFinanceiro', 'alternarStatusLancamentoFinanceiro', 'salvarFornecedor',
    'salvarMembroEquipe', 'salvarEdicaoItemEstoque', 'cadastrarItensEstoqueLote',
    'registrarEntradaEstoque', 'excluirItemEstoqueEditando', 'saveCompanyProfile',
    'enviarOrcamento', 'gerarPdfOrcamento'
  ];

  actionNames.forEach((name) => {
    const original = window[name];
    if (typeof original !== 'function' || original._busyGuarded) return;
    let running = false;

    const guarded = async function guardedSaveAction(...args) {
      if (running) return undefined;
      const trigger = window.event?.target?.closest?.('button') || null;
      const wasDisabled = Boolean(trigger?.disabled);
      running = true;
      if (trigger) {
        trigger.disabled = true;
        trigger.classList.add('is-busy');
        trigger.setAttribute('aria-busy', 'true');
      }
      try {
        return await original.apply(this, args);
      } finally {
        running = false;
        if (trigger) {
          trigger.disabled = wasDisabled;
          trigger.classList.remove('is-busy');
          trigger.removeAttribute('aria-busy');
        }
      }
    };
    guarded._busyGuarded = true;
    window[name] = guarded;
  });
})();
