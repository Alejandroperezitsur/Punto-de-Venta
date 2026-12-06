document.querySelector('form').addEventListener('submit',async event=>{
  event.preventDefault();
  const submit=event.target.querySelector('button');
  submit.disabled=true;
  try {
    const result=await window.firstRun.create(document.querySelector('#user').value,document.querySelector('#password').value);
    if(result) document.querySelector('[role=status]').textContent=result;
  } catch {
    document.querySelector('[role=status]').textContent = 'No se pudo completar la configuración.';
  } finally { submit.disabled=false; }
});