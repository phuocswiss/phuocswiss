import React, {useState} from 'react';
import {api, Form, label, useData} from './core';

export function StaffSetup({changed}) {
  const {data: locations} = useData('/admin/locations');
  const [saved, setSaved] = useState(0);
  const roleOptions = ['manager','sales','warehouse','accountant','viewer','owner']
    .map(value => ({value, label: label(value)}));
  const fields = [
    {key: 'name', label: 'Tên nhân viên'},
    {key: 'email', label: 'Email đăng nhập', type: 'email'},
    {key: 'password', label: 'Mật khẩu nhân viên', type: 'password', minLength: 12, maxLength: 128},
    {key: 'role', label: 'Vai trò', type: 'select', options: roleOptions},
    {key: 'location_id', label: 'Giới hạn cơ sở (để trống nếu làm việc toàn hệ thống)', type: 'select', required: false,
      options: (locations?.rows || []).map(row => ({value: row.id, label: row.name}))}
  ];
  return <details><summary>Thêm tài khoản nhân viên</summary>
    <Form key={saved} fields={fields} initial={{role: 'viewer'}} submit="Tạo tài khoản nhân viên"
      onSubmit={async values => { await api('/admin/users', values); setSaved(saved + 1); changed(); }} />
  </details>;
}

export function TaxReview({tax, demo, user, changed}) {
  if (tax.reviewed || !tax.prepared_by || tax.method === 'unconfigured' ||
      (!demo && tax.prepared_by === user.id) || !['owner','accountant'].includes(user.role)) return null;
  return <Form fields={[{key:'confirm',label:'Tôi đã kiểm tra căn cứ và phương pháp áp dụng',type:'checkbox'}]}
    submit="Duyệt cấu hình thuế" onSubmit={async values => {
      await api('/admin/settings/tax/approve', {confirm: values.confirm === true}); changed();
    }} />;
}
