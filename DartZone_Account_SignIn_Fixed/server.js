require('dotenv').config();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const isProd = process.env.NODE_ENV === 'production';
let parsedBaseUrl;
try { parsedBaseUrl = new URL(BASE_URL); } catch { throw new Error('BASE_URL must be a valid absolute URL.'); }
if (isProd && parsedBaseUrl.protocol !== 'https:') throw new Error('BASE_URL must use HTTPS in production.');
const SHIPPING_FLAT_PHP = Number(process.env.SHIPPING_FLAT_PHP || 150);
const FREE_SHIPPING_THRESHOLD_PHP = Number(process.env.FREE_SHIPPING_THRESHOLD_PHP || 3000);
if (!Number.isFinite(SHIPPING_FLAT_PHP) || SHIPPING_FLAT_PHP < 0 || !Number.isFinite(FREE_SHIPPING_THRESHOLD_PHP) || FREE_SHIPPING_THRESHOLD_PHP < 0) throw new Error('Shipping configuration must use non-negative numbers.');
if (isProd) app.set('trust proxy', 1);
const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  if (isProd) throw new Error('SESSION_SECRET must be set to a random value of at least 32 characters.');
  console.warn('WARNING: Set a unique SESSION_SECRET in .env before deployment.');
}
const db = new Database(path.join(dataDir, 'dartzone.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'customer', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT, order_number TEXT NOT NULL UNIQUE, user_id INTEGER,
 customer_name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL,
 city TEXT NOT NULL, province TEXT NOT NULL, postal_code TEXT NOT NULL, notes TEXT DEFAULT '',
 subtotal REAL NOT NULL, shipping REAL NOT NULL, total REAL NOT NULL,
 payment_status TEXT NOT NULL DEFAULT 'pending', order_status TEXT NOT NULL DEFAULT 'pending',
 payment_id TEXT, checkout_url TEXT, tracking_carrier TEXT NOT NULL DEFAULT '', tracking_number TEXT NOT NULL DEFAULT '', inventory_released INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS order_items (
 id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL, product_id TEXT NOT NULL,
 product_name TEXT NOT NULL, variant TEXT NOT NULL DEFAULT '', unit_price REAL NOT NULL, quantity INTEGER NOT NULL,
 FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS inventory (
 product_id TEXT PRIMARY KEY, stock INTEGER NOT NULL CHECK(stock >= 0),
 FOREIGN KEY(product_id) REFERENCES products(id)
);
CREATE TABLE IF NOT EXISTS products (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, price REAL NOT NULL CHECK(price >= 0), image TEXT NOT NULL,
 category TEXT NOT NULL, stock INTEGER NOT NULL DEFAULT 0, description TEXT NOT NULL DEFAULT '', variants TEXT NOT NULL DEFAULT '[]',
 active INTEGER NOT NULL DEFAULT 1
);
`);
// Lightweight migrations for databases created by earlier DartZone versions.
try { db.exec("ALTER TABLE products ADD COLUMN variants TEXT NOT NULL DEFAULT '[]'"); } catch (e) { if (!String(e.message).includes('duplicate column')) throw e; }
try { db.exec("ALTER TABLE order_items ADD COLUMN variant TEXT NOT NULL DEFAULT ''"); } catch (e) { if (!String(e.message).includes('duplicate column')) throw e; }
try { db.exec("ALTER TABLE orders ADD COLUMN tracking_carrier TEXT NOT NULL DEFAULT ''"); } catch (e) { if (!String(e.message).includes('duplicate column')) throw e; }
try { db.exec("ALTER TABLE orders ADD COLUMN tracking_number TEXT NOT NULL DEFAULT ''"); } catch (e) { if (!String(e.message).includes('duplicate column')) throw e; }
const catalog = require('./data/products.json');
const insertProduct = db.prepare(`INSERT INTO products(id,name,price,image,category,stock,description,variants) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,price=excluded.price,image=excluded.image,category=excluded.category,description=excluded.description,variants=excluded.variants`);
for (const p of catalog) insertProduct.run(p.id,p.name,p.price,p.image,p.category,p.stock,p.description || '',JSON.stringify(p.variants || []));
const insertInventory = db.prepare('INSERT OR IGNORE INTO inventory(product_id,stock) VALUES(?,?)');
for (const p of catalog) insertInventory.run(p.id,p.stock);

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: '30kb', verify: (req, res, buf) => { if (req.originalUrl === '/api/webhooks/paymongo') req.rawBody = Buffer.from(buf); } }));
app.use(express.urlencoded({ extended: false, limit: '10kb' }));
app.use('/api', (req, res, next) => {
 res.set('Cache-Control', 'no-store');
 res.set('Pragma', 'no-cache');
 next();
});
app.use(session({
 name: 'dartzone.sid', secret: process.env.SESSION_SECRET || 'development-only-change-this-secret-now',
 resave: false, saveUninitialized: false, store: new SQLiteStore({ db: 'sessions.sqlite', dir: dataDir }),
 cookie: { httpOnly: true, secure: isProd, sameSite: 'lax', maxAge: 1000*60*60*24*7 }
}));
// Synchronizer-token CSRF protection for every browser-originated write.
app.use((req,res,next)=>{
 if (['GET','HEAD','OPTIONS'].includes(req.method) || req.path === '/api/webhooks/paymongo') return next();
 const supplied=req.get('x-csrf-token')||'';
 const expected=req.session.csrfToken||'';
 if (!supplied || !expected || supplied.length!==expected.length || !crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(expected))) {
  return res.status(403).json({error:'Your session expired. Refresh the page and try again.'});
 }
 next();
});
const authLimit = rateLimit({ windowMs: 15*60*1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many attempts. Please try again later.' } });
const checkoutLimit = rateLimit({ windowMs: 15*60*1000, limit: 15, standardHeaders: 'draft-7', legacyHeaders: false });
const emailSchema = z.string().trim().email().max(254).transform(v=>v.toLowerCase());
function requireAuth(req,res,next){ if(!req.session.user) return res.status(401).json({error:'Please sign in to continue.'}); next(); }
function requireAdmin(req,res,next){ if(!req.session.user || req.session.user.role!=='admin') return res.status(403).json({error:'Administrator access required.'}); next(); }
function safeUser(u){ return {id:u.id,name:u.name,email:u.email,role:u.role}; }
function establishUserSession(req,res,user,statusCode=200){
 req.session.regenerate(err=>{
  if(err)return res.status(500).json({error:'Could not start a secure session. Please try again.'});
  req.session.user=user;
  req.session.csrfToken=crypto.randomBytes(32).toString('hex');
  req.session.save(saveError=>{
   if(saveError)return res.status(500).json({error:'Your account was verified, but the session could not be saved. Please sign in again.'});
   res.status(statusCode).json({user});
  });
 });
}
function newOrderNumber(){ return 'DZ-'+new Date().toISOString().slice(0,10).replace(/-/g,'')+'-'+crypto.randomBytes(3).toString('hex').toUpperCase(); }
async function sendPaidOrderEmail(order){ if(!process.env.SMTP_HOST||!process.env.SMTP_USER||!process.env.SMTP_PASS||!process.env.MAIL_FROM)return; try{const transport=nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),secure:process.env.SMTP_SECURE==='true',auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}});await transport.sendMail({from:process.env.MAIL_FROM,to:order.email,subject:`DartZone payment received - ${order.order_number}`,text:`Hi ${order.customer_name},\n\nWe have received your payment for order ${order.order_number}.\nTotal: PHP ${Number(order.total).toFixed(2)}\nOrder status: processing\n\nThank you for shopping with DartZone!`});}catch(e){console.error('Order email failed:',e.message);} }

app.get('/api/health', (req,res)=>res.json({ok:true,service:'DartZone Store'}));
app.get('/api/security/csrf',(req,res)=>{req.session.csrfToken ||= crypto.randomBytes(32).toString('hex');res.set('Cache-Control','no-store');res.json({token:req.session.csrfToken});});
app.get('/api/store-config',(req,res)=>res.json({shippingFlat:SHIPPING_FLAT_PHP,freeShippingThreshold:FREE_SHIPPING_THRESHOLD_PHP,currency:'PHP'}));
app.get('/api/products', (req,res)=>{
 const rows=db.prepare(`SELECT p.id,p.name,p.price,p.image,p.category,p.description,p.variants,i.stock FROM products p JOIN inventory i ON i.product_id=p.id WHERE p.active=1 ORDER BY p.name`).all();
 res.json({products:rows.map(p=>({...p,variants:JSON.parse(p.variants||'[]')}))});
});
app.get('/api/auth/me',(req,res)=>res.json({user:req.session.user || null}));
app.post('/api/auth/register',authLimit,async(req,res)=>{
 const schema=z.object({name:z.string().trim().min(2).max(80),email:emailSchema,password:z.string().min(10).max(72)});
 const parsed=schema.safeParse(req.body); if(!parsed.success) return res.status(400).json({error:parsed.error.issues[0].message});
 const {name,email,password}=parsed.data; if(Buffer.byteLength(password,'utf8')>72)return res.status(400).json({error:'Password must be 72 bytes or fewer.'});
 try { const hash=await bcrypt.hash(password,12); const result=db.prepare('INSERT INTO users(name,email,password_hash) VALUES(?,?,?)').run(name,email,hash); const user=safeUser(db.prepare('SELECT * FROM users WHERE id=?').get(result.lastInsertRowid)); establishUserSession(req,res,user,201); }
 catch(e){ if(String(e.code).includes('SQLITE_CONSTRAINT')) return res.status(409).json({error:'An account with this email already exists.'}); console.error(e);res.status(500).json({error:'Could not create account.'}); }
});
app.post('/api/auth/login',authLimit,async(req,res)=>{
 const parsed=z.object({email:emailSchema,password:z.string().min(1).max(72)}).safeParse(req.body); if(!parsed.success)return res.status(400).json({error:'Enter a valid email and password.'});
 if(Buffer.byteLength(parsed.data.password,'utf8')>72)return res.status(400).json({error:'Password must be 72 bytes or fewer.'});
 const user=db.prepare('SELECT * FROM users WHERE email=?').get(parsed.data.email);
 if(!user || !(await bcrypt.compare(parsed.data.password,user.password_hash))) return res.status(401).json({error:'Email or password is incorrect.'});
 establishUserSession(req,res,safeUser(user));
});
app.post('/api/auth/logout',(req,res)=>req.session.destroy(()=>{res.clearCookie('dartzone.sid');res.json({ok:true});}));
app.get('/api/orders',requireAuth,(req,res)=>{
 const orders=db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC').all(req.session.user.id);
 const items=db.prepare('SELECT product_id,product_name,variant,unit_price,quantity FROM order_items WHERE order_id=?');
 res.json({orders:orders.map(o=>({...o,items:items.all(o.id)}))});
});
const orderSchema=z.object({customerName:z.string().trim().min(2).max(100),email:emailSchema,phone:z.string().trim().min(7).max(30),address:z.string().trim().min(5).max(200),city:z.string().trim().min(2).max(80),province:z.string().trim().min(2).max(80),postalCode:z.string().trim().min(3).max(12),notes:z.string().trim().max(500).optional(),items:z.array(z.object({id:z.string().regex(/^[a-z0-9-]+$/),variant:z.string().trim().max(80).optional(),quantity:z.number().int().min(1).max(20)})).min(1).max(30)});
app.post('/api/checkout',requireAuth,checkoutLimit,async(req,res)=>{
 const parsed=orderSchema.safeParse(req.body); if(!parsed.success)return res.status(400).json({error:parsed.error.issues[0].message});
 const data=parsed.data; data.customerName=req.session.user.name; data.email=req.session.user.email; if(isProd&&(!process.env.PAYMONGO_SECRET_KEY||!process.env.PAYMONGO_WEBHOOK_SECRET))return res.status(503).json({error:'Online checkout is temporarily unavailable. Payment setup is incomplete.'}); if(process.env.PAYMONGO_SECRET_KEY&&!process.env.PAYMONGO_WEBHOOK_SECRET)return res.status(503).json({error:'Payment notifications are not configured yet. Please contact the store.'}); const merged=new Map(); for(const item of data.items){const key=`${item.id}::${item.variant||''}`;const current=merged.get(key)||{...item,quantity:0};current.quantity+=item.quantity;merged.set(key,current);}
 if([...merged.values()].some(item=>item.quantity>20))return res.status(400).json({error:'Maximum 20 units per product variant.'});
 const getProduct=db.prepare('SELECT p.id,p.name,p.price,p.variants,i.stock FROM products p JOIN inventory i ON i.product_id=p.id WHERE p.id=? AND p.active=1');
 const orderItems=[];let subtotal=0;
 for(const item of merged.values()){const p=getProduct.get(item.id);if(!p)return res.status(400).json({error:'A product in your cart is no longer available.'});if(item.quantity>p.stock)return res.status(409).json({error:`Only ${p.stock} unit(s) of ${p.name} are currently available.`});const variants=JSON.parse(p.variants||'[]');const variant=item.variant||variants[0]||'';if(variants.length&&!variants.includes(variant))return res.status(400).json({error:`Please select a valid option for ${p.name}.`});subtotal+=p.price*item.quantity;orderItems.push({...p,variant,quantity:item.quantity});}
 const shipping=subtotal>=FREE_SHIPPING_THRESHOLD_PHP?0:SHIPPING_FLAT_PHP;const total=Number((subtotal+shipping).toFixed(2));const orderNumber=newOrderNumber();
 const paymentEnabled=Boolean(process.env.PAYMONGO_SECRET_KEY&&process.env.PAYMONGO_WEBHOOK_SECRET);
 const create=db.transaction(()=>{if(paymentEnabled){const reserve=db.prepare('UPDATE inventory SET stock=stock-? WHERE product_id=? AND stock>=?');for(const p of orderItems){const changed=reserve.run(p.quantity,p.id,p.quantity);if(!changed.changes)throw new Error(`Stock changed for ${p.name}. Please refresh your cart.`);}}const r=db.prepare(`INSERT INTO orders(order_number,user_id,customer_name,email,phone,address,city,province,postal_code,notes,subtotal,shipping,total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(orderNumber,req.session.user?.id||null,data.customerName,data.email,data.phone,data.address,data.city,data.province,data.postalCode,data.notes||'',subtotal,shipping,total);const id=r.lastInsertRowid;const ins=db.prepare('INSERT INTO order_items(order_id,product_id,product_name,variant,unit_price,quantity) VALUES(?,?,?,?,?,?)');for(const p of orderItems)ins.run(id,p.id,p.name,p.variant,p.price,p.quantity);return id;});
 let orderId;try{orderId=create();}catch(e){return res.status(409).json({error:e.message||'Could not reserve inventory.'});}
 if(!paymentEnabled){return res.status(201).json({orderNumber,status:'awaiting_payment_setup',message:'Your order details were saved, but online payment is not enabled yet. Please contact the store to arrange payment.',total,shipping,orderId});}
 try{
  const methods=(process.env.PAYMONGO_PAYMENT_METHODS||'qrph').split(',').map(x=>x.trim()).filter(Boolean);
  const payload={data:{attributes:{line_items:orderItems.map(p=>({currency:'PHP',amount:Math.round(p.price*100),name:p.variant?`${p.name} (${p.variant})`:p.name,quantity:p.quantity})).concat(shipping?[{currency:'PHP',amount:Math.round(shipping*100),name:'Shipping',quantity:1}]:[]),payment_method_types:methods,reference_number:orderNumber,metadata:{order_number:orderNumber},send_email_receipt:true,success_url:`${BASE_URL}/order-success.html?order=${encodeURIComponent(orderNumber)}`,cancel_url:`${BASE_URL}/cart.html`}}};
  const response=await fetch('https://api.paymongo.com/v2/checkout_sessions',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(process.env.PAYMONGO_SECRET_KEY+':').toString('base64'),'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const result=await response.json();if(!response.ok)throw new Error(result.errors?.[0]?.detail||'Payment provider rejected the checkout.');
  const sessionData=result.data;if(!sessionData?.id||!sessionData?.attributes?.checkout_url)throw new Error('Payment provider returned an incomplete checkout session.');db.prepare('UPDATE orders SET payment_id=?,checkout_url=? WHERE id=?').run(sessionData.id,sessionData.attributes.checkout_url,orderId);
  res.status(201).json({orderNumber,checkoutUrl:sessionData.attributes.checkout_url,total,shipping});
 }catch(e){console.error('PayMongo checkout:',e.message);const restore=db.transaction(()=>{const o=db.prepare('SELECT id,inventory_released FROM orders WHERE id=?').get(orderId);if(!o||o.inventory_released)return;for(const item of db.prepare('SELECT product_id,quantity FROM order_items WHERE order_id=?').all(orderId))db.prepare('UPDATE inventory SET stock=stock+? WHERE product_id=?').run(item.quantity,item.product_id);db.prepare("UPDATE orders SET payment_status='failed',inventory_released=1 WHERE id=?").run(orderId);});restore();res.status(502).json({error:'We could not start online payment. Your order was saved as failed and reserved stock was released. Please try again.',orderNumber});}
});
app.post('/api/webhooks/paymongo',async(req,res)=>{
 const secret=process.env.PAYMONGO_WEBHOOK_SECRET;if(!secret)return res.status(503).send('Webhook secret not configured');
 const signature=req.get('paymongo-signature')||'';const parts=Object.fromEntries(signature.split(',').map(part=>{const i=part.indexOf('=');return i<0?[part,'']: [part.slice(0,i).trim(),part.slice(i+1).trim()];}));
 const rawBody=req.rawBody;if(!rawBody)return res.status(400).send('Missing raw webhook body');
 const timestamp=Number(parts.t);if(!Number.isFinite(timestamp)||Math.abs(Date.now()/1000-timestamp)>300)return res.status(400).send('Expired webhook signature');
 const expected=crypto.createHmac('sha256',secret).update(`${parts.t}.${rawBody.toString('utf8')}`).digest('hex');
 const received=parts.li||parts.te;
 if(!received||received.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(received),Buffer.from(expected)))return res.status(400).send('Invalid signature');
 let event;try{event=JSON.parse(rawBody.toString('utf8'));}catch{return res.status(400).send('Invalid JSON');}
 const attributes=event.data?.attributes||{};const type=attributes.type;const session=attributes.data||attributes.resource;const sessionId=session?.id;
 if(type==='checkout_session.payment.paid'&&sessionId){
  const changed=db.prepare("UPDATE orders SET payment_status='paid',order_status='processing' WHERE payment_id=? AND payment_status='pending' AND order_status<>'cancelled' AND inventory_released=0").run(sessionId);
  if(changed.changes){const paidOrder=db.prepare('SELECT * FROM orders WHERE payment_id=?').get(sessionId);if(paidOrder)await sendPaidOrderEmail(paidOrder);}
 }
 // PayMongo does not emit a Checkout Session expiry webhook. Pending reservations
 // are released by an explicit admin cancellation after checking the provider dashboard.
 res.sendStatus(200);
});
app.get('/api/admin/orders',requireAuth,requireAdmin,(req,res)=>{const orders=db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 200').all();res.json({orders});});
app.patch('/api/admin/orders/:id/tracking',requireAuth,requireAdmin,(req,res)=>{const parsed=z.object({carrier:z.string().trim().max(80).optional().default(''),trackingNumber:z.string().trim().max(120).optional().default('')}).safeParse(req.body);if(!parsed.success)return res.status(400).json({error:'Enter a valid carrier and tracking number.'});const r=db.prepare('UPDATE orders SET tracking_carrier=?,tracking_number=? WHERE id=?').run(parsed.data.carrier,parsed.data.trackingNumber,req.params.id);if(!r.changes)return res.status(404).json({error:'Order not found.'});res.json({ok:true});});
app.patch('/api/admin/orders/:id/status',requireAuth,requireAdmin,async(req,res)=>{
 const parsed=z.object({status:z.enum(['pending','processing','shipped','delivered','cancelled'])}).safeParse(req.body);
 if(!parsed.success)return res.status(400).json({error:'Invalid order status.'});
 try{
  const order=db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if(!order)return res.status(404).json({error:'Order not found.'});
  if(order.order_status==='cancelled' && parsed.data.status!=='cancelled') return res.status(409).json({error:'Cancelled orders cannot be reopened. Create a new order instead.'});
  if(['processing','shipped','delivered'].includes(parsed.data.status) && order.payment_status!=='paid') return res.status(409).json({error:'Only paid orders can be moved to processing, shipped, or delivered.'});
  if(parsed.data.status==='cancelled'&&order.payment_status!=='paid'&&order.payment_id&&!order.inventory_released){
   if(!process.env.PAYMONGO_SECRET_KEY)return res.status(503).json({error:'Payment configuration is missing. Verify the checkout session manually before releasing stock.'});
   const auth='Basic '+Buffer.from(process.env.PAYMONGO_SECRET_KEY+':').toString('base64');
   const expireResponse=await fetch(`https://api.paymongo.com/v1/checkout_sessions/${encodeURIComponent(order.payment_id)}/expire`,{method:'POST',headers:{Authorization:auth,'Content-Type':'application/json'}});
   if(!expireResponse.ok){
    const lookup=await fetch(`https://api.paymongo.com/v1/checkout_sessions/${encodeURIComponent(order.payment_id)}`,{headers:{Authorization:auth}});
    const current=await lookup.json().catch(()=>({}));
    const attrs=current.data?.attributes;
    const hasPaidPayment=Array.isArray(attrs?.payments)&&attrs.payments.some(p=>p.attributes?.status==='paid');
    if(attrs?.status!=='expired'||hasPaidPayment)return res.status(409).json({error:'PayMongo has not confirmed that this checkout is safely expired. Stock was not released. Check the payment status and try again.'});
   }
   const cancel=db.transaction(()=>{
    const fresh=db.prepare('SELECT * FROM orders WHERE id=?').get(order.id);
    if(!fresh||fresh.payment_status==='paid'||fresh.inventory_released)throw new Error('Order changed while cancellation was processing. Refresh and check its status.');
    for(const item of db.prepare('SELECT product_id,quantity FROM order_items WHERE order_id=?').all(order.id))db.prepare('UPDATE inventory SET stock=stock+? WHERE product_id=?').run(item.quantity,item.product_id);
    db.prepare("UPDATE orders SET order_status='cancelled',payment_status='cancelled',inventory_released=1 WHERE id=?").run(order.id);
   });cancel();
  }else{
   if(parsed.data.status==='cancelled'&&order.payment_status==='paid')return res.status(409).json({error:'This order is already paid. Process the refund separately before changing its order status.'});
   if(parsed.data.status==='cancelled')db.prepare("UPDATE orders SET order_status='cancelled',payment_status=CASE WHEN payment_id IS NULL THEN 'cancelled' ELSE payment_status END WHERE id=?").run(order.id);
   else db.prepare('UPDATE orders SET order_status=? WHERE id=?').run(parsed.data.status,order.id);
  }
  res.json({ok:true});
 }catch(e){console.error('Admin order status update:',e);res.status(500).json({error:e.message||'Could not update order.'});}
});
app.patch('/api/admin/inventory/:id',requireAuth,requireAdmin,(req,res)=>{const parsed=z.object({stock:z.number().int().min(0).max(100000)}).safeParse(req.body);if(!parsed.success)return res.status(400).json({error:'Stock must be a non-negative whole number.'});const r=db.prepare('UPDATE inventory SET stock=? WHERE product_id=?').run(parsed.data.stock,req.params.id);if(!r.changes)return res.status(404).json({error:'Product not found.'});res.json({ok:true});});
// Serve only public website files. Everything else (database, source, config) is blocked.
function isPublicPath(requestPath){
 let p; try { p = decodeURIComponent(requestPath); } catch { return false; }
 if (p === '/' || p === '/site.js' || p === '/public/js/store.js') return true;
 if (/^\/(index|about|contact|account|cart|checkout|admin|order-success|product-details)$/.test(p)) return true;
 return /^\/[^\/\\]+\.(html|css|jpe?g|png|webp|ico)$/i.test(p);
}
app.use((req,res,next)=>{ if (!isPublicPath(req.path)) return res.sendStatus(404); next(); });
app.use(express.static(__dirname,{extensions:['html'],dotfiles:'deny',index:'index.html'}));
app.use((err,req,res,next)=>{
 if (err instanceof SyntaxError && err.status === 400 && Object.prototype.hasOwnProperty.call(err, 'body')) return res.status(400).json({error:'The request contains invalid JSON.'});
 if (err && err.type === 'entity.too.large') return res.status(413).json({error:'The request is too large.'});
 console.error(err);res.status(500).json({error:'Something went wrong. Please try again.'});
});
app.listen(PORT,()=>console.log(`DartZone is running at ${BASE_URL}`));
