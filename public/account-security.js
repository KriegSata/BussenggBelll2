function createAccountSecurity({ document = globalThis.document, api, state, setBusy, onPasswordChanged, onSignInRequired, onPasswordReset = () => {} }) {
  const node = id => document.getElementById(id);
  const changeForm = node('change-password-form'), changeError = node('change-password-error');
  const resetDialog = node('password-reset-dialog');
  let changing = false, resetting = false;
  function requirePasswordChange(user) {
    node('change-password-username').value = user?.username || node('login-username').value;
    document.body.classList.add('signed-out');
    node('login-form').hidden = true; changeForm.hidden = false;
    node('workspace-content').hidden = true;
    node('change-password-title').focus({preventScroll:true});
  }
  function showLogin() {
    changeForm.reset(); changeForm.hidden = true; node('login-form').hidden = false;
    changeError.hidden = true; onSignInRequired();
  }
  changeForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (changing || !changeForm.reportValidity()) return;
    const password = node('new-account-password'), confirm = node('confirm-account-password');
    changeError.hidden = true;
    for (const input of [password,confirm]) input.removeAttribute('aria-invalid');
    if (password.value !== confirm.value) {
      changeError.textContent = 'The passwords do not match. Enter the same password in both fields.';
      changeError.hidden = false; confirm.setAttribute('aria-invalid','true'); confirm.focus(); return;
    }
    changing = true;
    const button = node('change-password-submit'); button.disabled = true; button.textContent = 'Saving password…';
    node('change-password-cancel').disabled = true; changeForm.setAttribute('aria-busy','true');
    try {
      await api('/api/account/password',{method:'POST',body:JSON.stringify({password:password.value,confirmPassword:confirm.value})});
      changeForm.reset();
      try {
        await onPasswordChanged();
        changeForm.hidden = true; node('login-form').hidden = false;
      } catch {
        showLogin();
      }
    } catch(error) {
      if (error.status === 401) { showLogin(); return; }
      changeError.textContent = error.uncertain ? 'Could not confirm the change. Retry, or return to log in and try your new password.' : error.message;
      changeError.hidden = false; changeError.focus({preventScroll:true});
    } finally {
      changing = false; button.disabled = false; button.textContent = 'Save password & continue';
      node('change-password-cancel').disabled = false; changeForm.setAttribute('aria-busy','false');
    }
  });
  node('change-password-cancel').addEventListener('click',async()=>{
    if (changing) return;
    try { await api('/api/logout',{method:'POST',body:'{}'}); showLogin(); }
    catch(error) { changeError.textContent=error.message; changeError.hidden=false; }
  });
  resetDialog.addEventListener('close',()=>{node('password-reset-secret').value='';node('password-reset-person').textContent='';});
  node('password-reset-close').addEventListener('click',()=>resetDialog.close());
  async function resetStaffPassword(person) {
    if(resetting || state.busy || state.user?.role!=='OWNER') return;
    resetting=true;setBusy(true);
    try {
      const result=await api('/api/people/reset-password',{method:'POST',body:JSON.stringify({id:person.id})});
      person.mustChangePassword = true;
      onPasswordReset(person);
      node('password-reset-person').textContent=`${person.fullName} (${person.username})`;
      node('password-reset-secret').value=result.temporaryPassword;
      resetDialog.showModal();node('password-reset-secret').focus();node('password-reset-secret').select();
    } catch(error) {
      const message=error.uncertain?'Could not confirm the reset. If you retry, a new temporary password will replace the previous one.':error.message;
      node('person-error').textContent=message;node('person-error').hidden=false;
    } finally {resetting=false;setBusy(false);}
  }
  return {requirePasswordChange,resetStaffPassword};
}
if(typeof module!=='undefined')module.exports={createAccountSecurity};
