import "dotenv/config";
import { MongoClient, ObjectId } from "mongodb";
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { env } from "./src/config/env.js";
import { configureDns } from "./src/config/dns.js";
configureDns();
const client = new MongoClient(env.MONGODB_URI);
await client.connect();
const db = client.db(env.DB_NAME);
const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL, basePath:"/api/auth", secret: env.BETTER_AUTH_SECRET,
  trustedOrigins:[env.CLIENT_URL], database: mongodbAdapter(db,{client}),
  advanced:{database:{generateId:()=>new ObjectId().toString()}},
  emailAndPassword:{enabled:true,minPasswordLength:6,autoSignIn:false},
  user:{modelName:"users", additionalFields:{ role:{type:["buyer","seller","admin"],required:false,defaultValue:"buyer",input:false}, status:{type:["active","blocked"],required:false,defaultValue:"active",input:false}, phone:{type:"string",required:false,input:false}, bio:{type:"string",required:false,input:false}, wishlist:{type:"string[]",required:false,defaultValue:[],input:false} } }
});
const email="temp.seller.check@pixelmart.test";
const existing = await db.collection("users").findOne({email});
if (existing) { await db.collection("users").deleteOne({_id: existing._id}); await db.collection("session").deleteMany({userId: String(existing._id)}); await db.collection("account").deleteMany({userId: String(existing._id)}); }
const res = await auth.api.signUpEmail({body:{name:"Temp Seller Check", email, password:"TempPass123!", image:""}});
const id = res?.user?.id;
const q = ObjectId.isValid(String(id)) ? {_id: String(id)} : {id: String(id)};
await db.collection("users").updateOne(q, {$set:{role:"seller",status:"active",updatedAt:new Date()}});
console.log("created " + email);
await client.close();
