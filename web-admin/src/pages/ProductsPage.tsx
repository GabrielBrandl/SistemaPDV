import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api, { getErrorMessage } from '../services/api';
import { useAuthStore } from '../store/auth';

type Tab = 'produtos' | 'categorias' | 'promocoes';

type Category = { id: string; nome: string; ativo: boolean; ordem: number };
type Product = {
  id: string;
  nome: string;
  categoria: string | null;
  preco: number;
  preco_original?: number;
  ativo: boolean;
  promocao?: { nome: string; descricao: string } | null;
};
type Promotion = {
  id: string;
  nome: string;
  tipo: 'percentual' | 'valor' | 'preco_fixo' | 'leve_pague';
  valor: number;
  leve_qtd: number;
  pague_qtd: number;
  escopo: 'todos' | 'categoria' | 'produtos';
  categoria: string | null;
  produto_ids: string[];
  dias_semana: number[];
  hora_inicio: string | null;
  hora_fim: string | null;
  ativo: boolean;
  descricao: string;
};

const DAYS = [
  { id: 0, label: 'Dom' },
  { id: 1, label: 'Seg' },
  { id: 2, label: 'Ter' },
  { id: 3, label: 'Qua' },
  { id: 4, label: 'Qui' },
  { id: 5, label: 'Sex' },
  { id: 6, label: 'Sáb' },
];

const emptyPromo = {
  nome: '',
  tipo: 'leve_pague' as Promotion['tipo'],
  valor: '',
  leve_qtd: '2',
  pague_qtd: '1',
  escopo: 'categoria' as Promotion['escopo'],
  categoria: 'Cervejas',
  hora_inicio: '',
  hora_fim: '',
  dias_semana: [] as number[],
};

export function ProductsPage() {
  const eventId = useAuthStore((s) => s.eventId);
  const setEventId = useAuthStore((s) => s.setEventId);
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('produtos');
  const [error, setError] = useState('');

  const [nome, setNome] = useState('');
  const [preco, setPreco] = useState('');
  const [categoria, setCategoria] = useState('Bebidas');
  const [novaCategoria, setNovaCategoria] = useState('');
  const [promo, setPromo] = useState(emptyPromo);

  const eventsQuery = useQuery({
    queryKey: ['events'],
    queryFn: async () => (await api.get('/events')).data as { id: string }[],
  });

  useEffect(() => {
    const first = eventsQuery.data?.[0]?.id;
    if (!eventId && first) setEventId(first);
  }, [eventId, eventsQuery.data, setEventId]);

  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => (await api.get('/categories')).data as Category[],
  });

  const { data: products } = useQuery({
    queryKey: ['products', eventId],
    queryFn: async () => {
      const { data } = await api.get('/products', { params: { event_id: eventId } });
      return data as Product[];
    },
    enabled: !!eventId,
  });

  const { data: promotions } = useQuery({
    queryKey: ['promotions'],
    queryFn: async () => (await api.get('/promotions')).data as Promotion[],
  });

  const activeCategories = useMemo(
    () => (categories || []).filter((c) => c.ativo),
    [categories],
  );

  const createProduct = useMutation({
    mutationFn: () => {
      if (!eventId) throw new Error('Nenhum evento ativo. Recarregue a página.');
      if (!nome.trim()) throw new Error('Informe o nome do produto');
      if (!preco || Number(preco) < 0) throw new Error('Informe um preço válido');
      return api.post('/products', {
        event_id: eventId,
        nome: nome.trim(),
        preco: Number(preco),
        categoria,
      });
    },
    onSuccess: () => {
      setNome('');
      setPreco('');
      setError('');
      queryClient.invalidateQueries({ queryKey: ['products', eventId] });
    },
    onError: (err) => setError(getErrorMessage(err, 'Não foi possível salvar o produto')),
  });

  const toggleProduct = useMutation({
    mutationFn: (product: Product) =>
      api.patch(`/products/${product.id}`, { ativo: !product.ativo }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['products', eventId] }),
    onError: (err) => setError(getErrorMessage(err, 'Não foi possível atualizar o produto')),
  });

  const createCategory = useMutation({
    mutationFn: () => {
      if (!novaCategoria.trim()) throw new Error('Informe o nome da categoria');
      return api.post('/categories', { nome: novaCategoria.trim() });
    },
    onSuccess: () => {
      setNovaCategoria('');
      setError('');
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err) => setError(getErrorMessage(err, 'Não foi possível salvar a categoria')),
  });

  const toggleCategory = useMutation({
    mutationFn: (category: Category) =>
      api.patch(`/categories/${category.id}`, { ativo: !category.ativo }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['categories'] }),
  });

  const createPromotion = useMutation({
    mutationFn: () => {
      if (!promo.nome.trim()) throw new Error('Informe o nome da promoção');
      return api.post('/promotions', {
        nome: promo.nome.trim(),
        tipo: promo.tipo,
        valor: promo.tipo === 'leve_pague' ? 0 : Number(promo.valor),
        leve_qtd: Number(promo.leve_qtd),
        pague_qtd: Number(promo.pague_qtd),
        escopo: promo.escopo,
        categoria: promo.escopo === 'categoria' ? promo.categoria : undefined,
        hora_inicio: promo.hora_inicio || undefined,
        hora_fim: promo.hora_fim || undefined,
        dias_semana: promo.dias_semana.length ? promo.dias_semana : undefined,
      });
    },
    onSuccess: () => {
      setPromo(emptyPromo);
      setError('');
      queryClient.invalidateQueries({ queryKey: ['promotions'] });
      queryClient.invalidateQueries({ queryKey: ['products', eventId] });
    },
    onError: (err) => setError(getErrorMessage(err, 'Não foi possível salvar a promoção')),
  });

  const togglePromotion = useMutation({
    mutationFn: (item: Promotion) =>
      api.patch(`/promotions/${item.id}`, { ativo: !item.ativo }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['promotions'] });
      queryClient.invalidateQueries({ queryKey: ['products', eventId] });
    },
  });

  return (
    <div>
      <h2 className="mb-2 text-2xl font-bold">Cardápio</h2>
      <p className="mb-6 text-sm text-slate-400">
        Cadastre categorias, produtos e promoções como cerveja em dobro ou happy hour.
      </p>

      <div className="mb-6 flex flex-wrap gap-2">
        {(
          [
            ['produtos', 'Produtos'],
            ['categorias', 'Categorias'],
            ['promocoes', 'Promoções'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setError('');
            }}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${
              tab === id ? 'bg-amber-500 text-slate-900' : 'bg-slate-800 text-slate-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      {!eventId && tab === 'produtos' && (
        <p className="mb-4 text-sm text-amber-300">
          Preparando o evento da casa para o cardápio…
        </p>
      )}

      {tab === 'produtos' && (
        <>
          <div className="mb-6 rounded-xl border border-slate-800 bg-slate-900 p-5">
            <h3 className="mb-4 font-semibold">Novo produto</h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <label className="block text-xs text-slate-400">
                Nome
                <input
                  placeholder="Ex.: Heineken"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                />
              </label>
              <label className="block text-xs text-slate-400">
                Preço
                <input
                  placeholder="12,00"
                  type="number"
                  min="0"
                  step="0.01"
                  value={preco}
                  onChange={(e) => setPreco(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                />
              </label>
              <label className="block text-xs text-slate-400">
                Categoria
                <select
                  value={categoria}
                  onChange={(e) => setCategoria(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                >
                  {activeCategories.map((c) => (
                    <option key={c.id} value={c.nome}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={!eventId || createProduct.isPending}
                onClick={() => createProduct.mutate()}
                className="self-end rounded-lg bg-amber-500 py-2 font-semibold text-slate-900 disabled:opacity-50"
              >
                {createProduct.isPending ? 'Salvando…' : 'Adicionar'}
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-800">
            <table className="w-full text-sm">
              <thead className="bg-slate-800 text-slate-300">
                <tr>
                  <th className="p-3 text-left">Produto</th>
                  <th className="p-3 text-left">Categoria</th>
                  <th className="p-3 text-right">Preço</th>
                  <th className="p-3 text-center">Status</th>
                  <th className="p-3 text-center">Ação</th>
                </tr>
              </thead>
              <tbody>
                {products?.map((p) => (
                  <tr key={p.id} className="border-t border-slate-800">
                    <td className="p-3">
                      {p.nome}
                      {p.promocao && (
                        <span className="ml-2 rounded bg-amber-500/20 px-2 py-0.5 text-xs text-amber-300">
                          {p.promocao.descricao}
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-slate-400">{p.categoria}</td>
                    <td className="p-3 text-right">
                      {p.promocao && Number(p.preco_original) !== Number(p.preco) ? (
                        <>
                          <span className="mr-2 text-slate-500 line-through">
                            R$ {Number(p.preco_original).toFixed(2)}
                          </span>
                          R$ {Number(p.preco).toFixed(2)}
                        </>
                      ) : (
                        <>R$ {Number(p.preco_original ?? p.preco).toFixed(2)}</>
                      )}
                    </td>
                    <td className="p-3 text-center">
                      <span
                        className={`rounded px-2 py-0.5 text-xs ${
                          p.ativo
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : 'bg-red-500/20 text-red-400'
                        }`}
                      >
                        {p.ativo ? 'Ativo' : 'Inativo'}
                      </span>
                    </td>
                    <td className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => toggleProduct.mutate(p)}
                        className="text-xs text-amber-400 hover:text-amber-300"
                      >
                        {p.ativo ? 'Desativar' : 'Ativar'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'categorias' && (
        <>
          <div className="mb-6 rounded-xl border border-slate-800 bg-slate-900 p-5">
            <h3 className="mb-4 font-semibold">Nova categoria</h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <label className="block text-xs text-slate-400 md:col-span-2">
                Nome da categoria
                <input
                  placeholder="Ex.: Cervejas, Drinks, Porções"
                  value={novaCategoria}
                  onChange={(e) => setNovaCategoria(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                />
              </label>
              <button
                type="button"
                onClick={() => createCategory.mutate()}
                className="self-end rounded-lg bg-amber-500 py-2 font-semibold text-slate-900"
              >
                Adicionar categoria
              </button>
            </div>
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-800">
            <table className="w-full text-sm">
              <thead className="bg-slate-800 text-slate-300">
                <tr>
                  <th className="p-3 text-left">Categoria</th>
                  <th className="p-3 text-center">Status</th>
                  <th className="p-3 text-center">Ação</th>
                </tr>
              </thead>
              <tbody>
                {categories?.map((c) => (
                  <tr key={c.id} className="border-t border-slate-800">
                    <td className="p-3">{c.nome}</td>
                    <td className="p-3 text-center">{c.ativo ? 'Ativa' : 'Inativa'}</td>
                    <td className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => toggleCategory.mutate(c)}
                        className="text-xs text-amber-400"
                      >
                        {c.ativo ? 'Desativar' : 'Ativar'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'promocoes' && (
        <>
          <div className="mb-6 rounded-xl border border-slate-800 bg-slate-900 p-5">
            <h3 className="mb-1 font-semibold">Nova promoção</h3>
            <p className="mb-4 text-xs text-slate-500">
              Exemplo: Cervejas em dobro = Leve 2 pague 1, categoria Cervejas.
            </p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="block text-xs text-slate-400">
                Nome da promoção
                <input
                  placeholder="Ex.: Cervejas em dobro"
                  value={promo.nome}
                  onChange={(e) => setPromo({ ...promo, nome: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                />
              </label>
              <label className="block text-xs text-slate-400">
                Tipo
                <select
                  value={promo.tipo}
                  onChange={(e) =>
                    setPromo({ ...promo, tipo: e.target.value as Promotion['tipo'] })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                >
                  <option value="leve_pague">Leve X pague Y (dobro / 2x1)</option>
                  <option value="percentual">Desconto percentual</option>
                  <option value="valor">Desconto em reais</option>
                  <option value="preco_fixo">Preço promocional</option>
                </select>
              </label>
              {promo.tipo === 'leve_pague' ? (
                <>
                  <label className="block text-xs text-slate-400">
                    Leve
                    <input
                      type="number"
                      min="2"
                      placeholder="2"
                      value={promo.leve_qtd}
                      onChange={(e) => setPromo({ ...promo, leve_qtd: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    Pague
                    <input
                      type="number"
                      min="1"
                      placeholder="1"
                      value={promo.pague_qtd}
                      onChange={(e) => setPromo({ ...promo, pague_qtd: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                    />
                  </label>
                </>
              ) : (
                <label className="block text-xs text-slate-400">
                  {promo.tipo === 'percentual' ? 'Percentual' : 'Valor'}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder={promo.tipo === 'percentual' ? '10' : '5,00'}
                    value={promo.valor}
                    onChange={(e) => setPromo({ ...promo, valor: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                  />
                </label>
              )}
              <label className="block text-xs text-slate-400">
                Alcance
                <select
                  value={promo.escopo}
                  onChange={(e) =>
                    setPromo({ ...promo, escopo: e.target.value as Promotion['escopo'] })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                >
                  <option value="categoria">Uma categoria</option>
                  <option value="todos">Todos os produtos</option>
                </select>
              </label>
              {promo.escopo === 'categoria' && (
                <label className="block text-xs text-slate-400">
                  Categoria
                  <select
                    value={promo.categoria}
                    onChange={(e) => setPromo({ ...promo, categoria: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.nome}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="block text-xs text-slate-400">
                Hora de início
                <input
                  type="time"
                  value={promo.hora_inicio}
                  onChange={(e) => setPromo({ ...promo, hora_inicio: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                />
              </label>
              <label className="block text-xs text-slate-400">
                Hora de fim
                <input
                  type="time"
                  value={promo.hora_fim}
                  onChange={(e) => setPromo({ ...promo, hora_fim: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-100"
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {DAYS.map((day) => {
                const on = promo.dias_semana.includes(day.id);
                return (
                  <button
                    key={day.id}
                    type="button"
                    onClick={() =>
                      setPromo({
                        ...promo,
                        dias_semana: on
                          ? promo.dias_semana.filter((d) => d !== day.id)
                          : [...promo.dias_semana, day.id],
                      })
                    }
                    className={`rounded-full px-3 py-1 text-xs ${
                      on ? 'bg-amber-500 text-slate-900' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {day.label}
                  </button>
                );
              })}
              <span className="self-center text-xs text-slate-500">
                Sem dia marcado = todos os dias
              </span>
            </div>
            <button
              type="button"
              onClick={() => createPromotion.mutate()}
              className="mt-4 rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-900"
            >
              Salvar promoção
            </button>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-800">
            <table className="w-full text-sm">
              <thead className="bg-slate-800 text-slate-300">
                <tr>
                  <th className="p-3 text-left">Promoção</th>
                  <th className="p-3 text-left">Regra</th>
                  <th className="p-3 text-left">Alcance</th>
                  <th className="p-3 text-center">Status</th>
                  <th className="p-3 text-center">Ação</th>
                </tr>
              </thead>
              <tbody>
                {promotions?.map((item) => (
                  <tr key={item.id} className="border-t border-slate-800">
                    <td className="p-3">{item.nome}</td>
                    <td className="p-3 text-slate-400">{item.descricao}</td>
                    <td className="p-3 text-slate-400">
                      {item.escopo === 'todos'
                        ? 'Todos'
                        : item.categoria || 'Produtos'}
                    </td>
                    <td className="p-3 text-center">{item.ativo ? 'Ativa' : 'Inativa'}</td>
                    <td className="p-3 text-center">
                      <button
                        type="button"
                        onClick={() => togglePromotion.mutate(item)}
                        className="text-xs text-amber-400"
                      >
                        {item.ativo ? 'Desativar' : 'Ativar'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
