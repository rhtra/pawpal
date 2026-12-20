import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { Pool } from 'pg';
import { z } from 'zod';

const app=express();
const isProduction = process.env.NODE_ENV === 'production';

const pool = new Pool(
  process.env.DATABASE_URL
    ? {
        connectionString: process.env.DATABASE_URL,
        ssl: isProduction
          ? { rejectUnauthorized: false }
          : undefined,
      }
    : {
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT || 5432),
        database: process.env.DB_NAME || 'pawpal',
        user: process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD,
        ssl: false,
      }
);

app.use(express.json());

const allowedOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://pawpal-by-art.netlify.app',
  process.env.CLIENT_ORIGIN,
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests without an Origin header (e.g. curl/Postman)
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    console.error('CORS blocked origin:', origin);
    return callback(new Error('Not allowed by CORS'));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.options('*', cors());

const PORT=Number(process.env.PORT||4000);
const SECRET=process.env.JWT_SECRET||'development-only-change-me';
app.set('trust proxy', 1);

app.use(helmet());app.use('/uploads',express.static(path.resolve('uploads')));app.use('/api/auth',rateLimit({windowMs:15*60*1000,limit:30}));
app.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100
}));
fs.mkdirSync(path.resolve('uploads'),{recursive:true});const storage=multer.diskStorage({destination:(_req,_file,cb)=>cb(null,path.resolve('uploads')),filename:(_req,file,cb)=>cb(null,`${Date.now()}-${Math.round(Math.random()*1e9)}${path.extname(file.originalname).toLowerCase()}`)});const upload=multer({storage,limits:{fileSize:5*1024*1024},fileFilter:(_req,file,cb)=>cb(null,['image/jpeg','image/png','image/webp'].includes(file.mimetype))});
type AuthReq=Request&{user?:{id:string}};function auth(req:AuthReq,res:Response,next:NextFunction){const h=req.headers.authorization;if(!h?.startsWith('Bearer ')){res.status(401).json({error:'Sign in required'});return}try{const d=jwt.verify(h.slice(7),SECRET) as {id:string};req.user={id:d.id};next()}catch{res.status(401).json({error:'Invalid or expired session'})}}
const asyncRoute=(fn:(req:AuthReq,res:Response)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>fn(req as AuthReq,res).catch(next);
app.get('/api/health',(_req,res)=>res.json({status:'ok'}));
const registerSchema=z.object({name:z.string().trim().min(2).max(100),email:z.string().email().max(200),password:z.string().min(8).max(100),phone:z.string().max(30).optional()});
app.post('/api/auth/register',asyncRoute(async(req,res)=>{const parsed=registerSchema.safeParse(req.body);if(!parsed.success){res.status(400).json({error:'Enter a name, valid email, and password of at least 8 characters.'});return}const {name,email,password,phone}=parsed.data;const hash=await bcrypt.hash(password,12);try{const q=await pool.query('INSERT INTO users(name,email,password_hash,phone) VALUES($1,LOWER($2),$3,$4) RETURNING id,name,email,phone',[name,email,hash,phone||null]);const user=q.rows[0];res.status(201).json({user,token:jwt.sign({id:user.id},SECRET,{expiresIn:'7d'})})}catch(e:any){if(e.code==='23505'){res.status(409).json({error:'An account with this email already exists.'});return}throw e}}));
app.post('/api/auth/login',asyncRoute(async(req,res)=>{const {email,password}=req.body||{};if(typeof email!=='string'||typeof password!=='string'){res.status(400).json({error:'Email and password are required.'});return}const q=await pool.query('SELECT id,name,email,phone,password_hash FROM users WHERE email=LOWER($1)',[email]);if(!q.rowCount||!await bcrypt.compare(password,q.rows[0].password_hash)){res.status(401).json({error:'Incorrect email or password.'});return}const {password_hash,...user}=q.rows[0];res.json({user,token:jwt.sign({id:user.id},SECRET,{expiresIn:'7d'})})}));
app.get('/api/auth/me',auth,asyncRoute(async(req,res)=>{const q=await pool.query('SELECT id,name,email,phone FROM users WHERE id=$1',[req.user!.id]);if(!q.rowCount){res.status(404).json({error:'Account not found'});return}res.json(q.rows[0])}));
app.get('/api/pets',auth,asyncRoute(async(req,res)=>{const q=await pool.query('SELECT * FROM pets WHERE user_id=$1 ORDER BY created_at DESC',[req.user!.id]);res.json(q.rows)}));
app.post('/api/pets',auth,upload.single('photo'),asyncRoute(async(req,res)=>{const {name,species,breed,age,notes}=req.body;if(!name||!species||!Number.isInteger(Number(age))||Number(age)<0){res.status(400).json({error:'Pet name, species, and valid age are required.'});return}const photo=req.file?`/uploads/${req.file.filename}`:null;const q=await pool.query('INSERT INTO pets(user_id,name,species,breed,age,notes,photo_url) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[req.user!.id,name,species,breed||'',Number(age),notes||'',photo]);res.status(201).json(q.rows[0])}));
app.delete('/api/pets/:id',auth,asyncRoute(async(req,res)=>{const q=await pool.query('DELETE FROM pets WHERE id=$1 AND user_id=$2 RETURNING id',[req.params.id,req.user!.id]);if(!q.rowCount){res.status(404).json({error:'Pet not found'});return}res.json({success:true})}));
app.get('/api/reservations',auth,asyncRoute(async(req,res)=>{const q=await pool.query(`SELECT r.*,p.name AS pet_name FROM reservations r JOIN pets p ON p.id=r.pet_id WHERE r.user_id=$1 ORDER BY r.start_at DESC`,[req.user!.id]);res.json(q.rows)}));
app.post('/api/reservations',auth,asyncRoute(async(req,res)=>{const {pet_id,service_type,start_at}=req.body;const rates:Record<string,number>={'Grooming':850,'Vet consultation':650};if(!rates[service_type]||!start_at||Number.isNaN(Date.parse(start_at))){res.status(400).json({error:'Choose a valid service and date.'});return}const pet=await pool.query('SELECT id FROM pets WHERE id=$1 AND user_id=$2',[pet_id,req.user!.id]);if(!pet.rowCount){res.status(400).json({error:'Choose one of your registered pets.'});return}const start=new Date(start_at);if(start.getTime()<Date.now()-60000){res.status(400).json({error:'Reservation date must be in the future.'});return}const q=await pool.query(`INSERT INTO reservations(user_id,pet_id,service_type,start_at,total_price) VALUES($1,$2,$3,$4,$5) RETURNING *`,[req.user!.id,pet_id,service_type,start,rates[service_type]]);const result=await pool.query('SELECT r.*,p.name AS pet_name FROM reservations r JOIN pets p ON p.id=r.pet_id WHERE r.id=$1',[q.rows[0].id]);res.status(201).json(result.rows[0])}));
app.post('/api/reservations/hotel',auth,asyncRoute(async(req,res)=>{const {pet_id,check_in,check_out,notes}=req.body;const start=new Date(check_in),end=new Date(check_out);
if (
  !pet_id ||
  !check_in ||
  !check_out ||
  !Number.isFinite(start.getTime()) ||
  !Number.isFinite(end.getTime()) ||
  end.getTime() <= start.getTime() ||
  start.getTime() < Date.now() - 60000
){res.status(400).json({error:'Enter a future check-in and a check-out later than check-in.'});return}const pet=await pool.query('SELECT id FROM pets WHERE id=$1 AND user_id=$2',[pet_id,req.user!.id]);if(!pet.rowCount){res.status(400).json({error:'Choose one of your registered pets.'});return}const billable=Math.ceil((end.getTime()-start.getTime())/(24*60*60*1000));const price=billable*1200;const q=await pool.query(`INSERT INTO reservations(user_id,pet_id,service_type,start_at,end_at,total_price,notes) VALUES($1,$2,'Pet hotel',$3,$4,$5,$6) RETURNING *`,[req.user!.id,pet_id,start,end,price,notes||'']);const result=await pool.query('SELECT r.*,p.name AS pet_name,$2::int AS billable_units FROM reservations r JOIN pets p ON p.id=r.pet_id WHERE r.id=$1',[q.rows[0].id,billable]);res.status(201).json(result.rows[0])}));
app.get('/api/products',asyncRoute(async(_req,res)=>{const q=await pool.query('SELECT id,name,description,category,price,stock,image_url FROM products WHERE active=true ORDER BY category,name');res.json(q.rows)}));
app.post('/api/orders',auth,asyncRoute(async(req,res)=>{const items=req.body?.items;if(!Array.isArray(items)||!items.length){res.status(400).json({error:'Your cart is empty.'});return}const client=await pool.connect();try{await client.query('BEGIN');let total=0;const lines=[];for(const item of items){const qty=Number(item.quantity);if(!Number.isInteger(qty)||qty<1||qty>99)throw new Error('Invalid quantity');const p=await client.query('SELECT id,name,price,stock FROM products WHERE id=$1 AND active=true FOR UPDATE',[item.product_id]);if(!p.rowCount||p.rows[0].stock<qty)throw new Error(`Insufficient stock for ${p.rows[0]?.name||'an item'}`);const product=p.rows[0];total+=Number(product.price)*qty;lines.push({product,qty})}const order=await client.query('INSERT INTO orders(user_id,total) VALUES($1,$2) RETURNING *',[req.user!.id,total]);for(const l of lines){await client.query('INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES($1,$2,$3,$4)',[order.rows[0].id,l.product.id,l.qty,l.product.price]);await client.query('UPDATE products SET stock=stock-$1 WHERE id=$2',[l.qty,l.product.id])}await client.query('COMMIT');res.status(201).json(order.rows[0])}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}}));
app.use((err:any,_req:Request,res:Response,_next:NextFunction)=>{console.error(err);if(err instanceof multer.MulterError){res.status(400).json({error:err.code==='LIMIT_FILE_SIZE'?'Image must be 5 MB or smaller.':'Invalid image upload.'});return}res.status(500).json({error:'Server error. Check the API logs.'})});
app.listen(PORT,()=>console.log(`PawPal API listening on http://localhost:${PORT}`));
