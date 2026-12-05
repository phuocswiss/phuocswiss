// A separate scrolling body keeps the close control reachable, including nested dialogs.
document.querySelectorAll('dialog').forEach(dialog=>{
 const close=dialog.querySelector('.close-dialog');
 if(!close)return;
 const tools=document.createElement('div');tools.className='dialog-tools';
 const brand=document.createElement('span');brand.textContent='PHƯỚC SWISS · PRIVATE MAISON';
 tools.append(brand,close);
 const body=document.createElement('div');body.className='dialog-body';body.tabIndex=0;body.setAttribute('role','region');body.setAttribute('aria-label','Nội dung cửa sổ');
 while(dialog.firstChild)body.append(dialog.firstChild);
 dialog.append(tools,body);dialog.classList.add('review-dialog');
});
if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&'IntersectionObserver' in window){
 const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
  if(entry.isIntersecting){entry.target.classList.add('review-reveal');observer.unobserve(entry.target)}
 }),{threshold:.12});
 document.querySelectorAll('.section-heading,.collection-card,.bridal-copy,.maison-copy,.diamond-copy,.service-grid>button,.journal-card,.closing,.network-editorial-heading').forEach(el=>observer.observe(el));
}
