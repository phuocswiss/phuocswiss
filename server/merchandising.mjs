import {all,one,run,choice,requireValue as need} from './db.mjs';
export const jewelryTypes={ring:'Nhẫn',necklace:'Dây chuyền',earrings:'Bông tai',bracelet:'Lắc tay',pendant:'Mặt dây chuyền',other:'Trang sức khác'};
export function inferredJewelryType(product){
 if(product.category!=='jewelry')return 'other';
 const name=product.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('đ','d').toLowerCase();
 return /mat day/.test(name)?'pendant':/day chuyen|kieng co|vong co/.test(name)?'necklace':/bong tai|hoa tai|khuyen tai/.test(name)?'earrings':/lac tay|vong tay/.test(name)?'bracelet':/nhan/.test(name)?'ring':'other';
}
export function productStorefront(product){
 const row=one('SELECT * FROM product_storefront WHERE product_id=?',product.id);
 const locationIds=row?JSON.parse(row.location_ids):all("SELECT DISTINCT i.location_id FROM items i JOIN locations l ON l.id=i.location_id WHERE i.product_id=? AND l.type='showroom' AND l.active=1",product.id).map(r=>r.location_id);
 const locations=all("SELECT id,name,address FROM locations WHERE type='showroom' AND active=1").filter(l=>locationIds.includes(l.id));
 return {jewelry_type:row?.jewelry_type||inferredJewelryType(product),location_ids:locationIds,locations,show_price:row?!!row.show_price:true};
}
export function validateStorefront(data,current){
 const previous=current?productStorefront(current):null;
 const jewelry_type=choice(data.jewelry_type??previous?.jewelry_type??(data.category==='jewelry'?'ring':'other'),Object.keys(jewelryTypes));
 const location_ids=data.location_ids??previous?.location_ids;
 need(Array.isArray(location_ids)&&location_ids.length<=20,'Chọn cơ sở kinh doanh cho sản phẩm.');
 if(!current||data.location_ids!==undefined)need(location_ids.length>0,'Chọn ít nhất một cơ sở kinh doanh.');
 need(new Set(location_ids).size===location_ids.length,'Cơ sở không được lặp.');
 for(const id of location_ids)need(typeof id==='string'&&one("SELECT id FROM locations WHERE id=? AND type='showroom' AND active=1",id),'Cơ sở không tồn tại hoặc đã ngừng hoạt động.');
 const show_price=data.show_price===undefined?(previous?.show_price??true):data.show_price;
 need(typeof show_price==='boolean','Trạng thái hiển thị giá không hợp lệ.');
 return {jewelry_type:data.category==='jewelry'?jewelry_type:'other',location_ids,show_price};
}
export function writeStorefront(productId,value){
 run('INSERT INTO product_storefront(product_id,jewelry_type,location_ids,show_price) VALUES(?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET jewelry_type=excluded.jewelry_type,location_ids=excluded.location_ids,show_price=excluded.show_price',productId,value.jewelry_type,JSON.stringify(value.location_ids),Number(value.show_price));
}
export function publicProduct(product){
 const info=productStorefront(product),price=info.show_price&&product.price>0?product.price:null;
 const {id,sku,name,short_name,category,gender,collection,material,description,image,created_at}=product;
 return {id,sku,name,short_name,category,gender,collection,material,description,image,created_at,...info,price,price_label:price===null?'Liên hệ':new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0}).format(price)};
}
