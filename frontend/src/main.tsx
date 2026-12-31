import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Archive, ArrowUpRight, Box, Check, ChevronDown, CircleAlert, ClipboardList, LoaderCircle, LogOut, PackagePlus, Plus, ShieldCheck, ShoppingBag, ShoppingCart, Store, Trash2, Users, X } from 'lucide-react';
import './styles.css';

type Role = 'ADMIN' | 'MANAGER' | 'CASHIER';
type Session = { accessToken: string; role: Role; shopId: number };
type Product = { id: number; shopId: number; sku: string; name: string; priceCents: number; stock: number; createdAt: string };
type User = { id: number; shopId: number; email: string; role: Role; active: boolean; createdAt: string };
type OrderItem = { id: number; productId: number; quantity: number; unitPriceCents: number };
type Order = { id: number; totalCents: number; createdAt: string; items: OrderItem[] };
type ApiError = Error & { status?: number };

const titles: Record<string, string> = { '/products': 'Products', '/new-order': 'New order', '/orders': 'Order history', '/employees': 'Employees' };
const AuthContext = createContext<{ session: Session | null; setSession: (session: Session | null) => void }>({ session: null, setSession: () => undefined });
const money = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const formatDate = (date: string) => new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date));
const newKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

async function api<T>(path: string, session: Session | null, options: { method?: string; body?: unknown; headers?: Record<string, string>; authPage?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (session?.accessToken) headers.Authorization = `Bearer ${session.accessToken}`;
  const response = await fetch(`/api${path}`, { method: options.method ?? 'GET', headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
  if (response.status === 401 && !options.authPage) window.dispatchEvent(new Event('session:expired'));
  const raw = await response.text();
  let data: unknown;
  try { data = raw ? JSON.parse(raw) : undefined; } catch { data = raw; }
  if (!response.ok) {
    const payload = data as { message?: string | string[] } | undefined;
    const message = Array.isArray(payload?.message) ? payload.message.join(' ') : payload?.message;
    const error = new Error(message || `Request failed (${response.status})`) as ApiError;
    error.status = response.status;
    throw error;
  }
  return data as T;
}

function App() {
  const [session, setSessionState] = useState<Session | null>(() => {
    try { const value = localStorage.getItem('stockroom-session'); return value ? JSON.parse(value) as Session : null; } catch { return null; }
  });
  const navigate = useNavigate();
  const setSession = (value: Session | null) => {
    setSessionState(value);
    if (value) localStorage.setItem('stockroom-session', JSON.stringify(value));
    else localStorage.removeItem('stockroom-session');
  };
  useEffect(() => {
    const expire = () => { setSession(null); navigate('/login', { replace: true, state: { message: 'Your session expired. Sign in again.' } }); };
    window.addEventListener('session:expired', expire);
    return () => window.removeEventListener('session:expired', expire);
  }, [navigate]);
  const value = useMemo(() => ({ session, setSession }), [session]);
  return <AuthContext.Provider value={value}><Routes>
    <Route path="/login" element={<AuthPage mode="login" />} />
    <Route path="/register" element={<AuthPage mode="register" />} />
    <Route element={<RequireAuth />}><Route element={<Shell />}>
      <Route index element={<Home />} />
      <Route path="products" element={<ProductsPage />} />
      <Route path="new-order" element={<RoleRoute roles={['CASHIER']}><NewOrderPage /></RoleRoute>} />
      <Route path="orders" element={<OrdersPage />} />
      <Route path="employees" element={<RoleRoute roles={['ADMIN']}><EmployeesPage /></RoleRoute>} />
    </Route></Route>
    <Route path="*" element={<Navigate to={session ? '/' : '/login'} replace />} />
  </Routes></AuthContext.Provider>;
}

function useAuth() { return useContext(AuthContext); }

function RequireAuth() {
  const { session } = useAuth();
  const location = useLocation();
  return session ? <Outlet /> : <Navigate to="/login" replace state={{ from: location.pathname }} />;
}

function RoleRoute({ roles, children }: { roles: Role[]; children: React.ReactNode }) {
  const { session } = useAuth();
  return session && roles.includes(session.role) ? <>{children}</> : <Navigate to="/" replace />;
}

function Shell() {
  const { session, setSession } = useAuth();
  const location = useLocation();
  const title = titles[location.pathname] ?? (location.pathname === '/' ? 'Overview' : 'Stockroom');
  const links = [
    { to: '/products', label: 'Products', icon: Box, roles: ['ADMIN', 'MANAGER', 'CASHIER'] },
    { to: '/new-order', label: 'New order', icon: ShoppingCart, roles: ['CASHIER'] },
    { to: '/orders', label: 'Order history', icon: ClipboardList, roles: ['ADMIN', 'MANAGER', 'CASHIER'] },
    { to: '/employees', label: 'Employees', icon: Users, roles: ['ADMIN'] },
  ];
  return <div className="app-frame">
    <aside className="rail">
      <Link to="/" className="brand"><span className="brand-mark"><Store size={19} strokeWidth={2.3} /></span><span>Stockroom</span></Link>
      <div className="rail-caption">Workspace</div>
      <nav className="nav-list">{links.filter((link) => link.roles.includes(session!.role)).map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon size={18} /><span>{label}</span>{to === '/new-order' && <span className="nav-pip" />}</NavLink>)}</nav>
      <div className="rail-bottom"><div className="tenant-badge"><span className="tenant-dot" /><div><small>Signed in as</small><strong>{session?.role.toLowerCase()}</strong></div><ChevronDown size={15} /></div><button className="logout-link" onClick={() => { setSession(null); }}><LogOut size={17} /> Sign out</button></div>
    </aside>
    <main className="main-area"><header className="topbar"><div className="mobile-brand"><span className="brand-mark"><Store size={18} /></span>Stockroom</div><h1>{title}</h1><div className="topbar-meta"><span className="role-chip">{session?.role}</span><span className="topbar-shop">Shop {session?.shopId}</span></div></header><div className="content"><Outlet /></div></main>
  </div>;
}

function Home() {
  const { session } = useAuth();
  const primary = session?.role === 'CASHIER' ? '/new-order' : '/products';
  const primaryLabel = session?.role === 'CASHIER' ? 'Start an order' : 'View products';
  return <section className="welcome-wrap"><div className="welcome-copy"><span className="welcome-kicker"><span className="live-dot" /> Your shop floor</span><h2>Keep the work<br />moving.</h2><p>Products, stock and orders for your shop, all in one place.</p><Link to={primary} className="button button-blue">{primaryLabel}<ArrowUpRight size={17} /></Link></div><div className="welcome-illustration" aria-hidden="true"><div className="shelf shelf-one"><span /><span /><span /></div><div className="shelf shelf-two"><span /><span /></div><div className="stock-stamp"><PackagePlus size={26} /><strong>Ready<br />to move</strong></div><div className="floor-line" /></div><div className="quick-links">{session?.role === 'ADMIN' && <Link to="/employees"><Users size={19} /><span><strong>People</strong><small>Manage your team</small></span><ArrowUpRight size={16} /></Link>}<Link to="/products"><Box size={19} /><span><strong>Products</strong><small>Review your catalog</small></span><ArrowUpRight size={16} /></Link><Link to="/orders"><ClipboardList size={19} /><span><strong>Orders</strong><small>See recent activity</small></span><ArrowUpRight size={16} /></Link></div></section>;
}

function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const isRegister = mode === 'register';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ shopName: '', email: '', password: '' });
  const { session, setSession } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  if (session) return <Navigate to="/" replace />;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const authBody = isRegister ? form : { email: form.email, password: form.password };
      const result = await api<Session>(isRegister ? '/auth/register-shop' : '/auth/login', null, { method: 'POST', body: authBody, authPage: true });
      setSession(result); navigate('/', { replace: true });
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const routeMessage = (location.state as { message?: string } | null)?.message;
  return <main className="auth-page"><section className="auth-visual"><Link to="/login" className="brand brand-light"><span className="brand-mark"><Store size={19} /></span>Stockroom</Link><div className="auth-art"><span className="auth-ring" /><span className="auth-box auth-box-a" /><span className="auth-box auth-box-b" /><span className="auth-box auth-box-c" /><div className="auth-art-label"><span>GOOD STOCK</span><strong>Good work<br />starts here.</strong></div></div><p className="auth-foot">A clear view of what moves through your shop.</p></section><section className="auth-form-side"><div className="auth-card"><div className="auth-mobile-brand"><span className="brand-mark"><Store size={18} /></span>Stockroom</div><div className="auth-heading"><span className="auth-kicker">{isRegister ? 'Set up your workspace' : 'Welcome back'}</span><h1>{isRegister ? 'Open your shop.' : 'Sign in to Stockroom.'}</h1><p>{isRegister ? 'Create a shop and its first administrator account.' : 'Use your shop account to pick up where you left off.'}</p></div>{routeMessage && <Notice kind="info">{routeMessage}</Notice>}{error && <Notice kind="error">{error}</Notice>}<form onSubmit={submit} className="form-stack">{isRegister && <Field label="Shop name"><input autoComplete="organization" required maxLength={160} value={form.shopName} onChange={(e) => setForm({ ...form, shopName: e.target.value })} placeholder="Northside Supply" /></Field>}<Field label="Email"><input type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@shop.com" /></Field><Field label="Password"><input type="password" autoComplete={isRegister ? 'new-password' : 'current-password'} required minLength={isRegister ? 12 : 1} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder={isRegister ? 'At least 12 characters' : 'Your password'} /></Field><button className="button button-blue button-full" disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : isRegister ? 'Create shop' : 'Sign in'}{!busy && <ArrowUpRight size={17} />}</button></form><div className="auth-switch">{isRegister ? 'Already have an account?' : 'Starting a new shop?'} <Link to={isRegister ? '/login' : '/register'}>{isRegister ? 'Sign in' : 'Register'}</Link></div><p className="auth-note"><ShieldCheck size={15} /> Your account only sees its own shop.</p></div></section></main>;
}

function ProductsPage() {
  const { session } = useAuth(); const canEdit = session?.role === 'MANAGER';
  const [products, setProducts] = useState<Product[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [form, setForm] = useState({ sku: '', name: '', price: '', stock: '' }); const [busy, setBusy] = useState(false);
  const load = async () => { setLoading(true); setError(''); try { setProducts(await api<Product[]>('/products', session)); } catch (err) { setError((err as Error).message); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, [session]);
  const create = async (event: React.FormEvent) => { event.preventDefault(); setBusy(true); setError(''); setNotice(''); try { await api('/products', session, { method: 'POST', body: { sku: form.sku, name: form.name, priceCents: Math.round(Number(form.price) * 100), stock: Number(form.stock) } }); setForm({ sku: '', name: '', price: '', stock: '' }); setNotice('Product added to your catalog.'); await load(); } catch (err) { setError((err as Error).message); } finally { setBusy(false); } };
  const update = async (product: Product, patch: Partial<Pick<Product, 'name' | 'priceCents' | 'stock'>>) => { setError(''); setNotice(''); try { const result = await api<Product>(`/products/${product.id}`, session, { method: 'PATCH', body: patch }); setProducts((current) => current.map((item) => item.id === result.id ? result : item)); setNotice(`${result.name} updated.`); return true; } catch (err) { setError((err as Error).message); return false; } };
  return <PageIntro kicker="Catalog" title="Products" description="Keep the catalog and available stock current." action={canEdit ? <span className="quiet-chip"><PackagePlus size={15} /> Manager tools</span> : undefined}>{error && <Notice kind="error">{error}</Notice>}{notice && <Notice kind="success">{notice}</Notice>}{canEdit && <form className="create-product panel" onSubmit={create}><div className="panel-heading"><div><h2>Add a product</h2><p>Prices are entered in dollars and stored in cents.</p></div><span className="panel-icon"><Plus size={19} /></span></div><div className="product-form-grid"><Field label="SKU"><input required maxLength={128} value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} placeholder="SKU-104" /></Field><Field label="Product name"><input required maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Product name" /></Field><Field label="Price"><div className="input-prefix"><span>$</span><input type="number" min="0" step="0.01" required value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="0.00" /></div></Field><Field label="Stock"><input type="number" min="0" step="1" required value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} placeholder="0" /></Field><button className="button button-blue add-button" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : <Plus size={17} />} Add product</button></div></form>}<section className="section-block"><div className="section-heading"><div><h2>All products <span className="count-pill">{loading ? '…' : products.length}</span></h2><p>{canEdit ? 'Edit stock or product details inline.' : 'Products available in your shop.'}</p></div></div>{loading ? <Loading label="Loading products" /> : products.length === 0 ? <EmptyState icon={<Box size={22} />} title="No products yet" detail={canEdit ? 'Add the first item to start building your catalog.' : 'Your manager has not added any products yet.'} /> : <div className="table-wrap"><table><thead><tr><th>Product</th><th>SKU</th><th>Price</th><th>In stock</th>{canEdit && <th>Update</th>}</tr></thead><tbody>{products.map((product) => <ProductRow key={product.id} product={product} canEdit={canEdit} onUpdate={update} />)}</tbody></table></div>}</section></PageIntro>;
}

function ProductRow({ product, canEdit, onUpdate }: { product: Product; canEdit: boolean; onUpdate: (product: Product, patch: Partial<Pick<Product, 'name' | 'priceCents' | 'stock'>>) => Promise<boolean> }) {
  const [edit, setEdit] = useState(false); const [name, setName] = useState(product.name); const [price, setPrice] = useState((product.priceCents / 100).toFixed(2)); const [stock, setStock] = useState(String(product.stock)); const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); const saved = await onUpdate(product, { name, priceCents: Math.round(Number(price) * 100), stock: Number(stock) }); setBusy(false); if (saved) setEdit(false); };
  return <tr><td><div className="product-cell"><span className="table-icon"><Box size={17} /></span><div>{edit ? <input className="mini-name-input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Product name" /> : <strong>{product.name}</strong>}<small>Product #{product.id}</small></div></div></td><td><span className="sku">{product.sku}</span></td><td>{edit ? <div className="input-prefix mini"><span>$</span><input type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} /></div> : <strong>{money(product.priceCents)}</strong>}</td><td>{edit ? <input className="mini-input" type="number" min="0" step="1" value={stock} onChange={(e) => setStock(e.target.value)} /> : <span className={`stock-state ${product.stock === 0 ? 'out' : product.stock < 5 ? 'low' : 'good'}`}><span />{product.stock} units</span>}</td>{canEdit && <td>{edit ? <div className="row-actions"><button className="icon-button save" onClick={() => void save()} disabled={busy} aria-label="Save product"><Check size={16} /></button><button className="icon-button" onClick={() => setEdit(false)} aria-label="Cancel editing"><X size={16} /></button></div> : <button className="text-action" onClick={() => setEdit(true)}>Edit details</button>}</td>}</tr>;
}

function EmployeesPage() {
  const { session } = useAuth(); const [users, setUsers] = useState<User[]>([]); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [form, setForm] = useState({ email: '', password: '', role: 'MANAGER' as 'MANAGER' | 'CASHIER' });
  const load = async () => { setLoading(true); try { setUsers(await api<User[]>('/users', session)); setError(''); } catch (err) { setError((err as Error).message); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, [session]);
  const create = async (event: React.FormEvent) => { event.preventDefault(); setBusy(true); setError(''); setNotice(''); try { await api('/users', session, { method: 'POST', body: form }); setNotice(`${form.role.toLowerCase()} account created.`); setForm({ email: '', password: '', role: form.role }); await load(); } catch (err) { setError((err as Error).message); } finally { setBusy(false); } };
  const deactivate = async (user: User) => { if (!window.confirm(`Deactivate ${user.email}? Their current access will stop.`)) return; setError(''); setNotice(''); try { await api(`/users/${user.id}/deactivate`, session, { method: 'PATCH' }); setNotice(`${user.email} deactivated.`); await load(); } catch (err) { setError((err as Error).message); } };
  return <PageIntro kicker="Team" title="Employees" description="Create accounts for the people who keep the shop running.">{error && <Notice kind="error">{error}</Notice>}{notice && <Notice kind="success">{notice}</Notice>}<form className="employee-form panel" onSubmit={create}><div className="panel-heading"><div><h2>Add an employee</h2><p>Passwords need at least 12 characters.</p></div><span className="panel-icon"><Users size={18} /></span></div><div className="employee-form-grid"><Field label="Email"><input type="email" required maxLength={320} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="teammate@shop.com" /></Field><Field label="Temporary password"><input type="password" minLength={12} maxLength={72} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="At least 12 characters" /></Field><Field label="Role"><select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as 'MANAGER' | 'CASHIER' })}><option value="MANAGER">Manager</option><option value="CASHIER">Cashier</option></select></Field><button className="button button-blue add-button" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : <Plus size={17} />} Add employee</button></div></form><section className="section-block"><div className="section-heading"><div><h2>Shop team <span className="count-pill">{loading ? '…' : users.length}</span></h2><p>Inactive accounts can no longer use their current tokens.</p></div></div>{loading ? <Loading label="Loading employees" /> : users.length === 0 ? <EmptyState icon={<Users size={22} />} title="No team members" detail="Add a manager or cashier to get started." /> : <div className="table-wrap"><table><thead><tr><th>Employee</th><th>Role</th><th>Status</th><th>Added</th><th /></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td><div className="person-cell"><span className="avatar">{user.email.charAt(0).toUpperCase()}</span><div><strong>{user.email}</strong><small>Account #{user.id}</small></div></div></td><td><span className={`role-label role-${user.role.toLowerCase()}`}>{user.role}</span></td><td><span className={`status-label ${user.active ? 'is-active' : 'is-inactive'}`}><span />{user.active ? 'Active' : 'Inactive'}</span></td><td className="date-cell">{formatDate(user.createdAt)}</td><td>{user.active && user.role !== 'ADMIN' && <button className="text-action danger" onClick={() => void deactivate(user)}>Deactivate</button>}</td></tr>)}</tbody></table></div>}</section></PageIntro>;
}

function NewOrderPage() {
  const { session } = useAuth(); const [products, setProducts] = useState<Product[]>([]); const [cart, setCart] = useState<Record<number, number>>({}); const [loading, setLoading] = useState(true); const [submitting, setSubmitting] = useState(false); const [error, setError] = useState(''); const [success, setSuccess] = useState<number | null>(null); const keyRef = useRef<string | null>(null);
  const entries = products.filter((item) => (cart[item.id] ?? 0) > 0); const total = entries.reduce((sum, item) => sum + item.priceCents * cart[item.id], 0); const quantity = entries.reduce((sum, item) => sum + cart[item.id], 0);
  useEffect(() => { let alive = true; setLoading(true); api<Product[]>('/products', session).then((items) => { if (alive) setProducts(items); }).catch((err: Error) => { if (alive) setError(err.message); }).finally(() => { if (alive) setLoading(false); }); return () => { alive = false; }; }, [session]);
  const setQty = (product: Product, value: number) => { setCart((current) => { const next = { ...current }; if (value <= 0) delete next[product.id]; else next[product.id] = Math.min(value, product.stock); return next; }); keyRef.current = null; setSuccess(null); setError(''); };
  const checkout = async () => { if (!entries.length) return; setSubmitting(true); setError(''); setSuccess(null); if (!keyRef.current) keyRef.current = newKey(); try { const order = await api<Order>('/orders', session, { method: 'POST', headers: { 'Idempotency-Key': keyRef.current }, body: { items: entries.map((product) => ({ productId: product.id, quantity: cart[product.id] })) } }); setSuccess(order.id); keyRef.current = null; setCart({}); setProducts((current) => current.map((product) => { const sold = cart[product.id] ?? 0; return sold ? { ...product, stock: product.stock - sold } : product; })); } catch (err) { setError((err as Error).message); } finally { setSubmitting(false); } };
  return <PageIntro kicker="Checkout" title="New order" description="Build an order from available stock. Prices are locked when it is placed.">{error && <Notice kind="error">{error}</Notice>}{success !== null && <Notice kind="success">Order #{success} was placed. Stock has been updated.</Notice>}{loading ? <Loading label="Loading products" /> : <div className="order-layout"><section className="order-products"><div className="section-heading"><div><h2>Available products</h2><p>Choose quantities, then review the order.</p></div></div>{products.length === 0 ? <EmptyState icon={<Box size={22} />} title="Nothing to order" detail="There are no products in the catalog yet." /> : <div className="order-product-list">{products.map((product) => <div className={`order-product ${product.stock === 0 ? 'unavailable' : ''}`} key={product.id}><span className="table-icon"><Box size={17} /></span><div className="order-product-info"><strong>{product.name}</strong><small>{product.sku} · {product.stock} in stock</small></div><strong className="order-price">{money(product.priceCents)}</strong><div className="stepper"><button disabled={!cart[product.id]} onClick={() => setQty(product, (cart[product.id] ?? 0) - 1)} aria-label={`Remove one ${product.name}`}>−</button><span>{cart[product.id] ?? 0}</span><button disabled={product.stock === 0 || (cart[product.id] ?? 0) >= product.stock} onClick={() => setQty(product, (cart[product.id] ?? 0) + 1)} aria-label={`Add one ${product.name}`}>+</button></div></div>)}</div>}</section><aside className="cart-panel"><div className="cart-heading"><span className="cart-icon"><ShoppingBag size={18} /></span><div><h2>Current order</h2><small>{quantity} {quantity === 1 ? 'item' : 'items'}</small></div></div>{entries.length === 0 ? <div className="cart-empty"><ShoppingCart size={23} /><p>Your order is empty.</p><small>Add products from the list.</small></div> : <div className="cart-lines">{entries.map((product) => <div key={product.id} className="cart-line"><div><strong>{product.name}</strong><small>{cart[product.id]} × {money(product.priceCents)}</small></div><strong>{money(product.priceCents * cart[product.id])}</strong><button onClick={() => setQty(product, 0)} className="remove-line" aria-label={`Remove ${product.name}`}><Trash2 size={15} /></button></div>)}</div>}<div className="cart-total"><span>Order total</span><strong>{money(total)}</strong></div><button className="button button-blue button-full checkout-button" disabled={!entries.length || submitting} onClick={() => void checkout()}>{submitting ? <LoaderCircle className="spin" size={18} /> : <Check size={17} />} {submitting ? 'Placing order' : 'Place order'}</button><p className="cart-hint">A retry uses the same checkout key. Editing the cart starts a new checkout.</p></aside></div>}</PageIntro>;
}

function OrdersPage() {
  const { session } = useAuth(); const [orders, setOrders] = useState<Order[]>([]); const [products, setProducts] = useState<Product[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  useEffect(() => { let alive = true; Promise.all([api<Order[]>('/orders', session), api<Product[]>('/products', session)]).then(([data, catalog]) => { if (alive) { setOrders(data); setProducts(catalog); } }).catch((err: Error) => { if (alive) setError(err.message); }).finally(() => { if (alive) setLoading(false); }); return () => { alive = false; }; }, [session]);
  const productNames = new Map(products.map((product) => [product.id, product.name]));
  return <PageIntro kicker="Activity" title="Order history" description="Orders placed in your shop, with the saved item prices and quantities.">{error && <Notice kind="error">{error}</Notice>}{loading ? <Loading label="Loading order history" /> : orders.length === 0 ? <EmptyState icon={<Archive size={22} />} title="No orders yet" detail={session?.role === 'CASHIER' ? 'Completed checkouts will appear here.' : 'Orders placed by your team will appear here.'} /> : <div className="order-history">{orders.map((order) => <article className="history-order" key={order.id}><div className="history-top"><div><span className="history-id">Order #{order.id}</span><span className="history-date">{formatDate(order.createdAt)}</span></div><div className="history-total">{money(order.totalCents)}<small>{order.items.reduce((sum, item) => sum + item.quantity, 0)} units</small></div></div><div className="history-items">{order.items.map((item) => <div className="history-item" key={item.id}><span className="history-item-icon"><Box size={16} /></span><span>{productNames.get(item.productId) ?? `Product #${item.productId}`}</span><span className="history-qty">{item.quantity} × {money(item.unitPriceCents)}</span><strong>{money(item.quantity * item.unitPriceCents)}</strong></div>)}</div></article>)}</div>}</PageIntro>;
}

function PageIntro({ kicker, title, description, action, children }: { kicker: string; title: string; description: string; action?: React.ReactNode; children: React.ReactNode }) {
  return <><div className="page-intro"><div><span className="page-kicker">{kicker}</span><h2>{title}</h2><p>{description}</p></div>{action}</div>{children}</>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="field"><span>{label}</span>{children}</label>; }
function Notice({ kind, children }: { kind: 'error' | 'success' | 'info'; children: React.ReactNode }) { const Icon = kind === 'error' ? CircleAlert : kind === 'success' ? Check : ShieldCheck; return <div className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'}><Icon size={17} /><span>{children}</span></div>; }
function Loading({ label }: { label: string }) { return <div className="loading-state"><LoaderCircle className="spin" size={19} />{label}</div>; }
function EmptyState({ icon, title, detail }: { icon: React.ReactNode; title: string; detail: string }) { return <div className="empty-state"><span className="empty-icon">{icon}</span><h3>{title}</h3><p>{detail}</p></div>; }

createRoot(document.getElementById('root')!).render(<React.StrictMode><BrowserRouter><App /></BrowserRouter></React.StrictMode>);
