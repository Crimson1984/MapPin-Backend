// 后端 Node.js 代码 (例如: routes/places.js)
const express = require('express');
const router = express.Router();
// 引入你的 token 验证中间件，防止非网站用户盗刷接口！
const authenticateToken = require('../middleware/auth'); // 根据你的实际路径调整

// --- 搜索真实世界地点 (高德代理接口) ---
router.get('/search', authenticateToken, async (req, res) => {
    const keyword = req.query.q;

    if (!keyword) {
        return res.json({ success: true, data: [] });
    }

    try {
        // ⚡️ 核心防御：从系统环境变量中悄悄取出 Key，前端绝对看不见
        const AMAP_KEY = process.env.AMAP_API_KEY; 
        
        // 拼接高德的真实请求地址
        const amapUrl = `https://restapi.amap.com/v3/place/text?keywords=${encodeURIComponent(keyword)}&offset=5&key=${AMAP_KEY}&extensions=base`;

        // ⚡️ 后端代替前端去向高德发起请求 (Node.js 18+ 原生支持 fetch)
        // 如果你的 Node 版本较老，可以 require('axios') 来发请求
        const response = await fetch(amapUrl);
        const data = await response.json();

        // 提取核心的 pois 数组，清洗后返回给前端
        if (data.status === '1' && data.pois) {
            res.json({ success: true, data: data.pois });
        } else {
            res.json({ success: true, data: [] });
        }

    } catch (err) {
        console.error('代理请求高德API灾难性失败:', err);
        res.status(500).json({ success: false, message: '服务器获取地图数据失败' });
    }
});

module.exports = router;