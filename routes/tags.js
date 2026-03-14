const express = require('express');
const router = express.Router();
const db = require('../config/db');
const authenticateToken = require('../middleware/auth');

// --- 获取标签联想提示接口 ---
router.get('/suggest', authenticateToken, async (req, res) => {
    const query = req.query.q;

    // 如果前端没传字，或者全是空格，直接返回空数组，节约性能
    if (!query || !query.trim()) {
        return res.json({ success: true, data: [] });
    }

    try {
        // ⚡️ 核心 SQL：前缀匹配 (LIKE '咖%') + 按热度排序 + 限制 5 条
        const sql = `
            SELECT name, usage_count 
            FROM tags 
            WHERE name LIKE ? 
            ORDER BY usage_count DESC 
            LIMIT 5
        `;
        
        // 注意：只在末尾加 %，这叫前缀匹配，能最大化利用数据库索引！
        const params = [`${query.trim()}%`]; 

        const [results] = await db.query(sql, params);
        
        res.json({ success: true, data: results });
    } catch (err) {
        console.error('标签联想接口报错:', err);
        res.status(500).json({ success: false, message: '获取联想失败' });
    }
});

module.exports = router;