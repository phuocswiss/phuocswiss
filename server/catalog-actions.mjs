import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {all,one,run,id,now,permit,version,audit,requireValue as need,str,dataDir,integer,choice} from './db.mjs';
import {validateStorefront,writeStorefront,productStorefront} from './merchandising.mjs';

export function saveCatalogProduct(user,productId,data){
 permit(user,'approve');
 const current=productId?one('SELECT * FROM products WHERE id=?',productId):null;
 if(productId)need(current,'Không tìm thấy sản phẩm.',404);
 if(current){version(current,data.version);need(!one('SELECT product_id FROM product_deletions WHERE product_id=?',current.id),'Khôi phục sản phẩm trước khi chỉnh sửa.',409)}
 const pid=current?.id||id('model_'),sku=str(data.sku,50),name=str(data.name,200),short=str(data.short_name||name,100),category=choice(data.category,['jewelry','diamond','gemstone','metal']);
 const info=validateStorefront({...data,category},current),gallery=data.images===undefined?undefined:validateProductImages(data.images);
 const image=gallery?gallery[0]?.image||'brand-emblem.png':str(data.image||current?.image||'brand-emblem.png',100);
 need(/^(ring-(151|149|148|104|152|154|155|106|159|156|150|147|110|160|122|135)\.png|brand-emblem\.png)$/.test(image)||one('SELECT name FROM product_media WHERE name=?',image),'Chọn hình trong thư viện hoặc tải ảnh sản phẩm.');
 need(!one('SELECT id FROM products WHERE sku=? AND id!=?',sku,pid),'SKU đã tồn tại.');
 const isPublic=data.public===undefined?(current?!!current.public:true):data.public;
 need(typeof isPublic==='boolean','Trạng thái hiển thị sản phẩm không hợp lệ.');
 const values=[sku,name,short,category,choice(data.gender||'unisex',['women','men','unisex']),choice(data.collection||'signature',['signature','promise','heritage','atelier']),str(data.material||'',200,false),str(data.description||'',3000,false),image,integer(data.price||0),integer(data.default_cost||0),integer(data.tax_bps||0,0,10000),integer(data.min_stock??2,0,1000),choice(data.status||'active',['active','archived']),Number(isPublic)];
 if(current)run('UPDATE products SET sku=?,name=?,short_name=?,category=?,gender=?,collection=?,material=?,description=?,image=?,price=?,default_cost=?,tax_bps=?,min_stock=?,status=?,public=?,version=version+1 WHERE id=?',...values,pid);
 else run('INSERT INTO products(sku,name,short_name,category,gender,collection,material,description,image,price,default_cost,tax_bps,min_stock,status,public,id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',...values,pid,now());
 writeStorefront(pid,info);
 if(gallery)writeProductImages(pid,gallery);else if(current&&image!==current.image)writeProductImages(pid,image==='brand-emblem.png'?[]:[{image,alt:''}]);
 audit(user.id,current?'catalog.updated':'catalog.created',pid,{sku,...info,public:isPublic,...(gallery?{images:gallery}:{})});
 const saved=one('SELECT * FROM products WHERE id=?',pid);return {...saved,...productStorefront(saved),images:productImages(saved)};
}

export function productImages(product){
 const images=all('SELECT image,alt FROM product_images WHERE product_id=? ORDER BY position',product.id);
 return images.length?images:product.image&&product.image!=='brand-emblem.png'?[{image:product.image,alt:''}]:[];
}
export function validateProductImages(images){
 need(Array.isArray(images)&&images.length<=12,'Mỗi sản phẩm có tối đa 12 ảnh.');
 const result=images.map(row=>{
  need(row&&typeof row==='object','Thông tin ảnh chưa hợp lệ.');
  const image=str(row.image,100),alt=str(row.alt??'',180,false);
  need(/^ring-(151|149|148|104|152|154|155|106|159|156|150|147|110|160|122|135)\.png$/.test(image)||one('SELECT name FROM product_media WHERE name=?',image),'Chọn ảnh trong thư viện hoặc tải ảnh sản phẩm.');
  return {image,alt};
 });
 need(new Set(result.map(row=>row.image)).size===result.length,'Không thêm trùng một ảnh vào sản phẩm.');
 return result;
}
export function writeProductImages(productId,images){
 run('DELETE FROM product_images WHERE product_id=?',productId);
 images.forEach((row,index)=>run('INSERT INTO product_images(product_id,image,position,alt) VALUES(?,?,?,?)',productId,row.image,index,row.alt));
}
export function saveProductImages(user,productId,data){
 permit(user,'approve');
 const product=one('SELECT * FROM products WHERE id=?',productId);version(product,data.version);
 need(!one('SELECT product_id FROM product_deletions WHERE product_id=?',productId),'Khôi phục sản phẩm trước khi chỉnh sửa.',409);
 const before=productImages(product),images=validateProductImages(data.images);
 writeProductImages(productId,images);
 run('UPDATE products SET image=?,version=version+1 WHERE id=?',images[0]?.image||'brand-emblem.png',productId);
 audit(user.id,'catalog.images_updated',productId,{before,images});
 return {...one('SELECT * FROM products WHERE id=?',productId),images};
}

export function catalogAction(user,productId,action,data){
 permit(user,'approve');
 const product=one('SELECT * FROM products WHERE id=?',productId);version(product,data.version);
 const deleted=one('SELECT * FROM product_deletions WHERE product_id=?',productId);
 if(action==='delete'){
  need(!deleted,'Sản phẩm đã ở trong thùng rác.',409);
  need(data.confirm_sku===product.sku,'Nhập đúng SKU để xác nhận xóa.');
  need(!one('SELECT id FROM network_offers WHERE product_id=? AND reserved>0',productId),'Sản phẩm còn đơn phân phối đang giữ hàng. Hoàn tất hoặc hủy giữ trước khi xóa.',409);
  run('INSERT INTO product_deletions VALUES(?,?,?)',productId,now(),user.id);
  run("UPDATE products SET status='archived',public=0,version=version+1 WHERE id=?",productId);
  run("UPDATE network_offers SET status='paused',version=version+1,updated_at=? WHERE product_id=?",now(),productId);
 }else{
  need(deleted,'Sản phẩm không có trong thùng rác.',409);
  run('DELETE FROM product_deletions WHERE product_id=?',productId);
  run("UPDATE products SET status='archived',public=0,version=version+1 WHERE id=?",productId);
 }
 audit(user.id,action==='delete'?'catalog.deleted':'catalog.restored',productId,{sku:product.sku});
 return {id:productId,action};
}
export function uploadProductImage(user,data){
 permit(user,'approve');
 const bytes=Buffer.from(str(data.base64,5600000),'base64');
 need(bytes.length>0&&bytes.length<=4*1024*1024,'Hình ảnh tối đa 4 MB.');
 let ext,mime;
 if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))){ext='png';mime='image/png'}
 else if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255){ext='jpg';mime='image/jpeg'}
 else if(bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'){ext='webp';mime='image/webp'}
 need(ext,'Chỉ nhận ảnh PNG, JPEG hoặc WebP.');
 const name='product-'+id()+'.'+ext;
 writeFileSync(path.join(dataDir,'files',name),bytes,{mode:0o600,flag:'wx'});
 run('INSERT INTO product_media VALUES(?,?,?,?,?)',name,mime,bytes.length,now(),user.id);
 audit(user.id,'catalog.image_uploaded',name,{size:bytes.length});return {image:name};
}
