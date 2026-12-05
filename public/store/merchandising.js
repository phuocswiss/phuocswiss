'use strict';
const jewelryNames={ring:'Nhẫn',necklace:'Dây chuyền',earrings:'Bông tai',bracelet:'Lắc tay',pendant:'Mặt dây chuyền',other:'Trang sức khác'};
const genderNames={women:'Nữ',men:'Nam',unisex:'Nam & nữ'};
const priceFormatter=new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0});
let jewelryFilter='all',locationFilter='all',storefrontLocations=typeof catalogLocations==='undefined'?[]:catalogLocations;
const departments=[{id:'necklace-men',type:'necklace',gender:'men',title:'Dây chuyền nam',eyebrow:'THE GENTLEMAN’S CHAIN',copy:'Đường nét mạnh mẽ. Dấu ấn riêng biệt.'},{id:'necklace-women',type:'necklace',gender:'women',title:'Dây chuyền nữ',eyebrow:'CLOSE TO YOUR HEART',copy:'Một điểm sáng, nâng niu từng khoảnh khắc.'},{id:'earrings',type:'earrings',gender:'all',title:'Bông tai nam & nữ',eyebrow:'A TOUCH OF BRILLIANCE',copy:'Nét chấm phá cho phong cách của bạn.'},{id:'bracelet',type:'bracelet',gender:'all',title:'Lắc tay nam & nữ',eyebrow:'AROUND YOUR MOMENTS',copy:'Chuyển động tinh tế. Vẻ đẹp tự nhiên.'}];
function jewelryType(p){return p.jewelry_type||'ring'}
function priceText(p){return typeof p.price==='number'&&p.price>0?priceFormatter.format(p.price):'Liên hệ'}
function productTypeLabel(p){return (jewelryNames[jewelryType(p)]||'Trang sức')+' · '+(genderNames[p.category]||'Nam & nữ')}
function matchesGender(p,gender){return gender==='all'||p.category===gender||p.category==='unisex'}
function departmentArt(type){
 const paths=type==='necklace'?'<path d="M55 32C40 100 67 168 120 180C173 168 200 100 185 32"/><path d="M62 35C52 98 76 155 120 167C164 155 188 98 178 35"/><path d="m120 167 17 23-17 23-17-23Z"/>':type==='earrings'?'<path d="M65 53c-28 0-37 46-14 65 23 18 48-7 40-30"/><path d="M175 53c28 0 37 46 14 65-23 18-48-7-40-30"/><path d="m65 117 18 30-18 30-18-30ZM175 117l18 30-18 30-18-30Z"/><circle cx="65" cy="52" r="7"/><circle cx="175" cy="52" r="7"/>':'<ellipse cx="120" cy="120" rx="78" ry="57" transform="rotate(-20 120 120)"/><ellipse cx="120" cy="120" rx="66" ry="45" transform="rotate(-20 120 120)"/><path d="m71 79 11-15 15 6-11 15ZM145 153l15-12 13 8-15 12Z"/>';
 return '<svg viewBox="0 0 240 240" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+paths+'</g></svg>';
}
function renderDepartments(){
 const root=document.querySelector('#department-grid');if(!root)return;
 root.innerHTML=departments.map(group=>{
  const items=products.filter(p=>jewelryType(p)===group.type&&matchesGender(p,group.gender)),lead=items[0];
  return `<article class="department-card department-${group.id}"><div class="department-art">${lead?`<img src="${escapeHtml(lead.image)}" alt="${escapeHtml(lead.name)}" loading="lazy">`:departmentArt(group.type)}</div><div class="department-copy"><p class="eyebrow">${group.eyebrow}</p><h3>${group.title}</h3><p>${group.copy}</p>${lead?`<div class="department-feature"><span>${escapeHtml(lead.name)}</span><strong>${escapeHtml(priceText(lead))}</strong></div>`:'<p class="department-empty">Khám phá thêm tại showroom cùng chuyên viên Phước Swiss.</p>'}<a href="#catalogue" data-department="${group.id}">${items.length?'Khám phá '+items.length+' sản phẩm':'Khám phá danh mục'} <span aria-hidden="true">↗</span></a></div></article>`;
 }).join('');
}
function prepareCatalogFilters(){
 const select=document.querySelector('#location-filter');
 select.innerHTML='<option value="all">Tất cả cơ sở</option>'+storefrontLocations.map(l=>`<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)}</option>`).join('');
 if(!storefrontLocations.some(l=>l.id===locationFilter))locationFilter='all';select.value=locationFilter;
}
function activateDepartment(id){const group=departments.find(g=>g.id===id);if(!group)return;category=group.gender;jewelryFilter=group.type;styleFilter='all';locationFilter='all';renderProducts();closeMenus();}
let refreshingCatalog=false,lastCatalogRefresh=0;
async function refreshCatalog(){
 if(refreshingCatalog||Date.now()-lastCatalogRefresh<1000)return;
 refreshingCatalog=true;lastCatalogRefresh=Date.now();
 try{
  const base=document.querySelector('meta[name="app-base"]')?.content||'',response=await fetch(base+'/api/catalog',{cache:'no-store'});if(!response.ok)return;
  const result=await response.json();if(!Array.isArray(result.products))return;
  products=result.products.map(p=>({...p,category:p.gender,product_category:p.category,image:base+'/brand-assets/'+p.image,images:(p.images||[]).map(row=>({...row,image:base+'/brand-assets/'+row.image}))}));
  storefrontLocations=result.locations||[];prepareCatalogFilters();
  favorites=favorites.filter(id=>productById(id));recent=recent.filter(id=>productById(id));compared=compared.filter(id=>productById(id));
  if(currentProduct&&!productById(currentProduct.id)){currentProduct=null;document.querySelector('#product-dialog')?.close()}
  renderProducts();renderRecent();updateFavorites();updateCompare();
  if(currentProduct&&document.querySelector('#product-dialog').open)showProduct(currentProduct.id);
 }catch{}finally{refreshingCatalog=false}
}
document.addEventListener('DOMContentLoaded',()=>{
 prepareCatalogFilters();renderDepartments();
 document.querySelector('#jewelry-filter').addEventListener('change',e=>{jewelryFilter=e.target.value;styleFilter='all';renderProducts()});
 document.querySelector('#location-filter').addEventListener('change',e=>{locationFilter=e.target.value;renderProducts()});
 document.addEventListener('click',e=>{const link=e.target.closest('[data-department]');if(link)activateDepartment(link.dataset.department)});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCatalog()});
 window.addEventListener('focus',refreshCatalog);
 window.addEventListener('pageshow',e=>{if(e.persisted)refreshCatalog()});
 window.addEventListener('storage',e=>{if(e.key==='pswiss-catalog-updated')refreshCatalog()});
});
