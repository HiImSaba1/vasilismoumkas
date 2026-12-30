const mysql=require("mysql2/promise");

async function main(){
  const db=await mysql.createConnection({
    host:"127.0.0.1",port:3306,user:"root",password:"",
    database:"next_vasilismoumkas"
  });
  try{
    const [columns]=await db.query("SHOW COLUMNS FROM automation_jobs");
    if(!columns.some(column=>column.Field==="preview_notified_at")){
      // Migration 023 is schema-only: do not rewrite or reschedule any jobs.
      await db.query("ALTER TABLE automation_jobs ADD COLUMN preview_notified_at DATETIME NULL AFTER completed_at");
      console.log("Added local migration 023 preview column.");
    }
    const [indexes]=await db.query("SHOW INDEX FROM automation_jobs WHERE Key_name='idx_jobs_preview'");
    if(!indexes.length){
      await db.query("CREATE INDEX idx_jobs_preview ON automation_jobs (status,preview_notified_at,scheduled_for)");
      console.log("Added local migration 023 preview index.");
    }else{
      const actual=indexes.sort((a,b)=>a.Seq_in_index-b.Seq_in_index).map(index=>index.Column_name);
      if(actual.join(",")!=="status,preview_notified_at,scheduled_for")throw Error("Existing idx_jobs_preview differs; inspect before continuing.");
    }
    await db.query("SELECT preview_notified_at FROM automation_jobs LIMIT 0");
    console.log("PASS - Local automation preview schema available. No jobs rescheduled or emails sent.");
  }finally{await db.end()}
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
