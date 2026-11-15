const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAccountSecurity}=require('../public/account-security');
function fixture(api=async()=>({})){
 const nodes=new Map(),calls=[],state={user:{role:'OWNER'},busy:false};let continued=0,signedOut=0;const resets=[];
 function node(id){if(!nodes.has(id))nodes.set(id,{hidden:true,open:false,value:'',textContent:'',children:[],events:{},attributes:new Map(),focus(){},select(){},append(child){this.children.push(child);},replaceChildren(){this.children=[];},setAttribute(k,v){this.attributes.set(k,v);},removeAttribute(k){this.attributes.delete(k);},addEventListener(k,fn){this.events[k]=fn;},showModal(){this.open=true;},close(){this.open=false;this.events.close?.();},reportValidity(){return true;},reset(){node('new-account-password').value='';node('confirm-account-password').value='';}});return nodes.get(id);}
 const document={getElementById:node,createElement:()=>node(Symbol()),body:{classList:{add(){}}}};
 const ui=createAccountSecurity({document,state,onPasswordReset:person=>resets.push({...person}),api:async(...args)=>{calls.push(args);return api(...args);},setBusy:value=>{state.busy=value;},onPasswordChanged:async()=>{continued++;},onSignInRequired:()=>{signedOut++;}});
 return {ui,node,calls,state,resets,continued:()=>continued,signedOut:()=>signedOut};
}
test('Owner reset displays the temporary password once and wipes it on dialog dismissal',async()=>{
 const f=fixture(async()=>({temporaryPassword:'Temporary-value-only'}));
 await f.ui.resetStaffPassword({id:7,fullName:'Test Staff',username:'staff'});
 assert.equal(f.resets.length,1);assert.equal(f.resets[0].mustChangePassword,true);
 assert.equal(f.node('password-reset-secret').value,'Temporary-value-only');assert.equal(f.node('password-reset-dialog').open,true);
 assert.equal(f.calls[0][0],'/api/people/reset-password');assert.equal(f.calls[0][1].headers,undefined);
 f.node('password-reset-dialog').close();assert.equal(f.node('password-reset-secret').value,'');assert.equal(f.node('password-reset-person').textContent,'');assert.equal(f.state.busy,false);
});
test('required change stage preserves account identity for autofill and rejects mismatched passwords locally',async()=>{
 const f=fixture();f.ui.requirePasswordChange({username:'staff'});
 assert.equal(f.node('login-form').hidden,true);assert.equal(f.node('change-password-form').hidden,false);assert.equal(f.node('change-password-username').value,'staff');
 f.node('new-account-password').value='new-password!';f.node('confirm-account-password').value='different';
 await f.node('change-password-form').events.submit({preventDefault(){}});assert.equal(f.calls.length,0);assert.equal(f.node('change-password-error').hidden,false);
 f.node('confirm-account-password').value='new-password!';
 await f.node('change-password-form').events.submit({preventDefault(){}});assert.equal(f.continued(),1);assert.equal(f.node('new-account-password').value,'');
});

test('unconfirmed reset does not mark the account as requiring a password change',async()=>{
 const f=fixture(async()=>{throw Object.assign(new Error('Offline'),{uncertain:true});});
 const person={id:7,fullName:'Test Staff',username:'staff'};await f.ui.resetStaffPassword(person);
 assert.equal(f.resets.length,0);assert.equal(person.mustChangePassword,undefined);assert.equal(f.node('password-reset-dialog').open,false);assert.match(f.node('person-error').textContent,/Could not confirm/);
});
