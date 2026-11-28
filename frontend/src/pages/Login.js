import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [wrongCredentials, setWrongCredentials] = useState(false); // login yoki parol xato
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  // Login yoki parol o'zgartirilishi bilan xato va qizil tugma yo'qoladi
  const clearError = () => {
    if (error) {
      setError('');
      setWrongCredentials(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading || wrongCredentials) return;
    setError('');
    setWrongCredentials(false);
    setLoading(true);
    try {
      const res = await api.post('/auth/login', { username, password });
      login(res.data.user, res.data.token);
      // Super admin kartalar sahifasiga, admin o'z sahifasiga
      navigate(res.data.user.role === 'super_admin' ? '/superadmin/cards' : '/admin/cards', { replace: true });
    } catch (err) {
      const status = err.response?.status;
      if (status === 400 || status === 401) {
        setWrongCredentials(true);
        setError('Login yoki parol xato');
      } else if (!err.response) {
        setError("Serverga ulanib bo'lmadi. Internetni tekshirib, qayta urinib ko'ring");
      } else {
        setError("Serverda xatolik yuz berdi. Birozdan keyin qayta urinib ko'ring");
      }
      setLoading(false); // tugma qotib qolmasligi uchun
    }
  };

  let buttonClass = 'bg-blue-600 hover:bg-blue-700';
  if (loading) buttonClass = 'bg-blue-600 opacity-60 cursor-wait';
  else if (wrongCredentials) buttonClass = 'bg-red-600 cursor-not-allowed';
  else if (error) buttonClass = 'bg-red-600 hover:bg-red-700';

  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center">
      <div className="bg-white p-8 rounded-xl shadow-lg w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-gray-900">Karta Boshqaruvi 123</h1>
          <p className="text-sm text-gray-500 mt-1">Hisobingizga kiring</p>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-300 text-red-700 px-4 py-3 rounded-lg mb-4 text-sm font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Foydalanuvchi nomi</label>
            <input
              type="text"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                clearError();
              }}
              className="w-full border border-gray-300 rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              placeholder="Foydalanuvchi nomini kiriting"
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Parol</label>
            <input
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clearError();
              }}
              className="w-full border border-gray-300 rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              placeholder="Parolni kiriting"
              required
            />
          </div>
          <button
            type="submit"
            disabled={loading || wrongCredentials}
            className={`w-full text-white py-2.5 rounded-lg font-medium transition-colors mt-2 ${buttonClass}`}
          >
            {loading ? 'Kirilmoqda...' : 'Kirish'}
          </button>
        </form>
      </div>
    </div>
  );
}
