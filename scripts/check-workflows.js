require('dotenv').config({quiet:true});
const {Client}=require('pg');
const {workflowIntegrity}=require('../src/workflow-integrity');
(async()=>{
  const client=new Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
  try{
    await client.connect();await client.query('BEGIN READ ONLY');
    const results=await workflowIntegrity({prepare(sql){return {all:async()=>(await client.query(sql)).rows};}});
    await client.query('COMMIT');
    console.log(JSON.stringify({issues:results,issueCount:Object.values(results).reduce((sum,rows)=>sum+rows.length,0),
      externalConnections:{hermes:'NOT_IMPLEMENTED',onlineBookingCollection:'NOT_IMPLEMENTED',smsCredentialsPresent:Boolean(process.env.BOOKING_SMS_PROVIDER && (process.env.BOOKING_SMS_API_KEY || process.env.BOOKING_SMS_AUTH_TOKEN))}},null,2));
    if(Object.values(results).some(rows=>rows.length))process.exitCode=1;
  }catch(error){console.error('Workflow check failed: '+(error.code||'database unavailable'));process.exitCode=1;}
  finally{await client.end().catch(()=>{});}
})();
