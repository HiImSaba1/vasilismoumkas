const mysql=require("mysql2/promise");
async function main(){
 const db=await mysql.createConnection({host:"127.0.0.1",port:3306,user:"root",password:"",database:"next_vasilismoumkas"});
 try{
   const [columns]=await db.query("SHOW COLUMNS FROM automation_jobs");
   const fields=new Set(columns.map(column=>column.Field));
   const additions=[];
   if(!fields.has("send_mode"))additions.push("ADD COLUMN send_mode ENUM('automatic','manual') NOT NULL DEFAULT 'automatic' AFTER template_id");
   if(!fields.has("timezone"))additions.push("ADD COLUMN timezone VARCHAR(64) NOT NULL DEFAULT 'Europe/Athens' AFTER scheduled_for");
   if(additions.length){
     await db.query("ALTER TABLE automation_jobs "+additions.join(", "));
     console.log("Added missing local migration 025 schema columns.");
   }
   await db.query("SELECT send_mode,timezone,preview_notified_at FROM automation_jobs LIMIT 0");
   console.log("PASS - local queue schema ready; no jobs cancelled, created or retimed. Existing rows receive the column defaults.");
 }finally{await db.end()}
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
