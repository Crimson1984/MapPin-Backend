// MapPin-Backend/server.js
const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config(); // 加载 .env 环境变量

const app = express();

// ==========================================
// 🛡️ 0. 基础中间件 (安全与解析)
// ==========================================
// ⚡️ 核心改造：精准放行 Vite 前端的请求
app.use(cors({
    origin: [
        'http://localhost:5173', 
        'http://127.0.0.1:5173', 
        'https://localhost',     // ⚠️ Capacitor 安卓 App 的专属身份
        'http://localhost',      // ⚠️ 备用身份
        'https://mappin.garvofadge.dpdns.org' // 你的正式域名
    ], // 只允许你的 Svelte 前端访问
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'], // 允许前端携带 Token
    credentials: true // 如果你有用到 cookie/session，这个必须为 true
}));

app.use(express.json()); // 解析 JSON 请求体
app.use(express.urlencoded({ extended: true })); // 解析表单数据

// ==========================================
// 📂 1. 静态资源托管 (仅限媒体文件，不再托管 HTML！)
// ==========================================
// 1.1 拦截 favicon 请求
app.get('/favicon.ico', (req, res) => res.status(204).end());

// 1.2 托管公开头像
// 访问 http://localhost:3000/uploads/avatars/xxx.jpg -> 直接读取硬盘
app.use('/uploads/avatars', express.static(path.join(__dirname, 'uploads/avatars')));

// 🚨 注意：删除了 public 文件夹托管！
// 至于 resources 文件夹，由于你原来是由 fileRoutes 里的拦截器控制权限的，所以这里不需要再暴露出去了。

// ==========================================
// 🚦 2. 挂载业务路由 (和原来完全一样)
// ==========================================
// ⚠️ 确保你的 routes 文件夹里已经有了这些文件
const authRoutes = require('./routes/auth');     // 登录注册
const noteRoutes = require('./routes/notes');    // 笔记增删改查
const fileRoutes = require('./routes/files');    // 文件上传与安全访问
const userRoutes = require('./routes/users');    // 用户信息/头像
const friendRoutes = require('./routes/friends');// 好友系统
const gaodeRoutes = require('./routes/gaode');//高德api
const tagsRoutes = require('./routes/tags')

// 挂载路由
app.use('/', authRoutes); 
app.use('/notes', noteRoutes); 
app.use('/', fileRoutes); // 处理 /api/upload 和 /uploads/resources/*
app.use('/users', userRoutes);
app.use('/friends', friendRoutes);
app.use('/gaode', gaodeRoutes);
app.use('/tags',tagsRoutes);


// ==========================================
// 🧯 3. 全局错误处理 (兜底)
// ==========================================
app.use((err, req, res, next) => {
    // 处理 Multer 文件上传错误 (如文件太大)
    if (err.name === 'MulterError') { 
        return res.status(400).json({ success: false, message: '文件上传出错: ' + err.message });
    }
    // 处理其他未知错误
    console.error('🔥 服务器内部错误:', err);
    res.status(500).json({ success: false, message: '服务器内部错误' });
});

// ==========================================
// 🚀 4. 启动服务器
// ==========================================
const PORT = process.env.PORT || 3000;

app.listen(PORT, '0.0.0.0' ,() => {
    console.log(`=================================`);
    console.log(`🚀 MapPin 后端 API 已启动`);
    console.log(`📡 监听端口: ${PORT}`);
    console.log(`🛡️  CORS 已配置，允许来自 5173 端口的请求`);
    console.log(`=================================`);
});