const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {EventEmitter}=require('node:events');
const source=fs.readFileSync(require.resolve('../src/server'),'utf8');
const code=source.slice(source.indexOf('function serveStatic('),source.indexOf('const server = http.createServer'));
function harness(){
  const stream=new EventEmitter();stream.pipe=()=>{stream.piped=true;};
  const res={headersSent:false,writeHead(status){this.status=status;this.headersSent=true;},destroy(){this.destroyed=true;}};
  const context=vm.createContext({path,staticRoot:path.resolve('dist'),fs:{stat:(_file,done)=>done(null,{isFile:()=>true}),createReadStream:()=>stream},text:(response,status)=>{response.status=status;}});
  vm.runInContext(code,context);context.serveStatic({},res,'/delivery-orders.js');
  return {stream,res};
}
test('a static asset disappearing during rebuild returns 404 without crashing the server',()=>{
  const {stream,res}=harness();stream.emit('error',Object.assign(new Error('Missing asset'),{code:'ENOENT'}));
  assert.equal(res.status,404);assert.equal(res.headersSent,false);
});
test('static asset responses begin only after the stream opens and handle later read errors',()=>{
  const {stream,res}=harness();assert.equal(res.status,undefined);stream.emit('open');
  assert.equal(res.status,200);assert.equal(stream.piped,true);stream.emit('error',new Error('Read failed'));
  assert.equal(res.destroyed,true);
});
