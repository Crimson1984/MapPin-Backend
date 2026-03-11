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

// --- 逆地理编码 (坐标转地名) ---
router.get('/regeo', authenticateToken, async (req, res) => {
    // 1. 获取前端传来的 经度(lng) 和 纬度(lat)
    const { lat, lng } = req.query;

    if (!lat || !lng) {
        return res.status(400).json({ success: false, message: '必须提供经纬度参数' });
    }

    try {
        const AMAP_KEY = process.env.AMAP_API_KEY; 
        
        // 2. 格式化坐标：高德要求"经度,纬度"，且最多保留6位小数
        const formattedLng = parseFloat(lng).toFixed(6);
        const formattedLat = parseFloat(lat).toFixed(6);
        const locationStr = `${formattedLng},${formattedLat}`;

        // 3. 拼接请求地址：必须加上 extensions=all 才能获取 AOI 和 POI 等高级信息
        const amapUrl = `https://restapi.amap.com/v3/geocode/regeo?key=${AMAP_KEY}&location=${locationStr}&extensions=all`;

        // 4. 发送请求
        const response = await fetch(amapUrl);
        const data = await response.json();

        if (data.status === '1' && data.regeocode) {
            const regeo = data.regeocode;
            let bestName = '';

            // ⚡️ 核心黑科技：智能地名提取算法 (优先级：AOI > POI > 街道)
            
            // 优先级 1：AOI (面状区域，例如 "北京大学", "颐和园", "万达广场")
            if (regeo.aois && regeo.aois.length > 0) {
                bestName = regeo.aois[0].name;
            } 
            // 优先级 2：POI (兴趣点，例如 "瑞幸咖啡", "全家便利店")
            else if (regeo.pois && regeo.pois.length > 0) {
                // 通常取距离最近的第一个 POI
                bestName = regeo.pois[0].name;
            } 
            // 优先级 3：兜底方案，使用行政区划拼接 (例如 "朝阳区建外街道")
            else {
                const ac = regeo.addressComponent;
                const district = ac.district || '';
                const township = ac.township || '';
                const street = (ac.streetNumber && ac.streetNumber.street) ? ac.streetNumber.street : '';
                bestName = `${district}${township}${street}`;
            }

            // 如果连兜底都没有，就返回默认的完整格式化地址
            if (!bestName) {
                bestName = regeo.formatted_address || '未知地点';
            }

            // 5. 将提纯后的地名返回给前端
            res.json({ 
                success: true, 
                locationName: bestName,
                // 把完整数据也丢给前端备用，万一前端想展示更详细的地址呢
                fullData: regeo 
            });
        } else {
            res.json({ success: false, message: '解析地址失败' });
        }

    } catch (err) {
        console.error('高德逆地理编码请求灾难性失败:', err);
        res.status(500).json({ success: false, message: '服务器解析坐标失败' });
    }
});

module.exports = router;