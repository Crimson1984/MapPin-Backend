const express = require('express');
const router = express.Router();
const db = require('../config/db');

const authenticateToken = require('../middleware/auth');

const path = require('path');
const fs = require('fs');
const xss = require('xss'); // 如果你有用到

// --- 获取笔记接口 (支持好友可见性) ---
router.get('/', authenticateToken, async (req, res) => {
    const currentUser = req.user.username; 
    const targetUser = req.query.targetUser; 

    console.log(`[读取] 用户 ${currentUser} 正在请求 ${targetUser || '全图'} 地图数据...`);

    let sql = '';
    let params = [];

    // SQL 拼接逻辑保持完全不变
    if (targetUser) {
        //孤芳自赏
        if (currentUser === targetUser) {
            sql = `
                SELECT 
                    notes.*,
                    (
                        SELECT GROUP_CONCAT(tags.name SEPARATOR ',') 
                        FROM note_tags 
                        JOIN tags ON note_tags.tag_id = tags.id 
                        WHERE note_tags.note_id = notes.id
                    ) AS tags 
                FROM notes 
                WHERE username = ?
            `;
            params = [currentUser];
        } else {    //看他人笔记
            sql = `
                SELECT
                    notes.*, 
                        (
                            SELECT GROUP_CONCAT(tags.name SEPARATOR ',') 
                            FROM note_tags 
                            JOIN tags ON note_tags.tag_id = tags.id 
                            WHERE note_tags.note_id = notes.id
                        ) AS tags 
                    FROM notes
                WHERE username = ? 
                AND (
                    visibility = 'public'
                    OR (
                        visibility = 'friends' 
                        AND EXISTS (
                            SELECT 1 FROM friendships 
                            WHERE status = 'accepted'
                            AND (
                                (requester = ? AND receiver = ?) OR 
                                (requester = ? AND receiver = ?)
                            )
                        )
                    )
                )
            `;
            params = [targetUser, currentUser, targetUser, targetUser, currentUser];
        }
    } else {    //看全图笔记
        sql = `
            SELECT 
                notes.*, 
                    (
                        SELECT GROUP_CONCAT(tags.name SEPARATOR ',') 
                        FROM note_tags 
                        JOIN tags ON note_tags.tag_id = tags.id 
                        WHERE note_tags.note_id = notes.id
                    ) AS tags 
                FROM notes 
            WHERE 
                visibility = 'public' 
                OR 
                username = ? 
                OR 
                (
                    visibility = 'friends' 
                    AND username IN (
                        SELECT receiver FROM friendships WHERE requester = ? AND status = 'accepted'
                        UNION
                        SELECT requester FROM friendships WHERE receiver = ? AND status = 'accepted'
                    )
                )
        `;
        params = [currentUser, currentUser, currentUser];
    }

    try {
        const [results] = await db.query(sql, params);
        res.json(results);
    } catch (err) {
        console.error('获取笔记列表错误:', err);
        res.status(500).json({ error: '服务器内部错误' });
    }
});

// --- 搜索笔记接口 (带全局权限过滤) ---
router.get('/search', authenticateToken, async (req, res) => {
    const currentUser = req.user.username; 
    const searchQuery = req.query.q; // 获取前端传来的关键字 ?q=xxx

    if (!searchQuery) {
        return res.json([]); // 如果没传关键字，直接返回空数组
    }

    console.log(`[搜索] 用户 ${currentUser} 正在搜索笔记: "${searchQuery}"`);

    // ⚡️ 核心业务逻辑：判断是“泛搜索”还是“精准标签搜索”
    const isTagStrictSearch = searchQuery.startsWith('#');
    // 如果带了 #，就把 # 剔除掉，拿纯净的词去搜标签
    const cleanSearchQuery = isTagStrictSearch ? searchQuery.slice(1).trim() : searchQuery.trim();
    const likeQuery = `%${cleanSearchQuery}%`;

    // ⚡️ 极其强大的 SQL 引擎
    let sql = '';
    let params = [];

    if (isTagStrictSearch) {
        // 🎯 模式 A：精准标签搜索 (只看标签，忽略标题和正文)
        sql = `
            SELECT notes.*, 
                (SELECT GROUP_CONCAT(tags.name SEPARATOR ',') FROM note_tags JOIN tags ON note_tags.tag_id = tags.id WHERE note_tags.note_id = notes.id) AS tags
            FROM notes 
            WHERE 
                EXISTS (
                    SELECT 1 FROM note_tags 
                    JOIN tags ON note_tags.tag_id = tags.id 
                    WHERE note_tags.note_id = notes.id AND tags.name = ?
                )
                AND (
                    visibility = 'public' 
                    OR username = ? 
                    OR (visibility = 'friends' AND username IN (
                        SELECT receiver FROM friendships WHERE requester = ? AND status = 'accepted'
                        UNION
                        SELECT requester FROM friendships WHERE receiver = ? AND status = 'accepted'
                    ))
                )
            ORDER BY created_at DESC LIMIT 30
        `;
        // 精准匹配，不加 %
        params = [cleanSearchQuery, currentUser, currentUser, currentUser];

    } else {
        // 🌍 模式 B：全能泛搜索 (标题、正文、标签，三管齐下)
        sql = `
            SELECT notes.*, 
                (SELECT GROUP_CONCAT(tags.name SEPARATOR ',') FROM note_tags JOIN tags ON note_tags.tag_id = tags.id WHERE note_tags.note_id = notes.id) AS tags
            FROM notes 
            WHERE 
                (
                    title LIKE ? 
                    OR content LIKE ? 
                    OR EXISTS (
                        SELECT 1 FROM note_tags 
                        JOIN tags ON note_tags.tag_id = tags.id 
                        WHERE note_tags.note_id = notes.id AND tags.name LIKE ?
                    )
                )
                AND (
                    visibility = 'public' 
                    OR username = ? 
                    OR (visibility = 'friends' AND username IN (
                        SELECT receiver FROM friendships WHERE requester = ? AND status = 'accepted'
                        UNION
                        SELECT requester FROM friendships WHERE receiver = ? AND status = 'accepted'
                    ))
                )
            ORDER BY created_at DESC LIMIT 30
        `;
        params = [likeQuery, likeQuery, likeQuery, currentUser, currentUser, currentUser];
    }

    try {
        const [results] = await db.query(sql, params);
        res.json({ success: true, data: results });
    } catch (err) {
        console.error('搜索引擎崩溃:', err);
        res.status(500).json({ success: false, message: '服务器内部错误' });
    }
});


// --- 发布新笔记 ---
// router.post('/', authenticateToken, async (req, res) => {
//     const username = req.user.username; 
//     const { title, content, lat, lng, visibility, location_name } = req.body;

//     const cleanTitle = xss(title);      //数据清洗
//     const cleanContent = content;       //暂时将清洗交给前端DOMPurify
//     const safeVisibility = visibility || 'public';
//     const clean_location_name = xss(location_name);

//     console.log(`[发布笔记] 用户 ${username} 正在发布笔记...`);

//     const sql = 'INSERT INTO notes (username, title, content, lat, lng, visibility, location_name) VALUES (?, ?, ?, ?, ?, ?, ?)';
    
//     try {
//         const [result] = await db.query(sql, [username, cleanTitle, cleanContent, lat, lng, safeVisibility, clean_location_name]);
        
//         console.log(`[发布成功] 用户 ${username} 发布笔记${result.insertId}`);

//         res.json({ 
//             success: true, 
//             id: result.insertId, // ⚡️ 这里的 result.insertId 依然可用
//             message: '发布成功',
//             note: { id: result.insertId, username, title, content, lat, lng, visibility: safeVisibility, created_at: new Date(), location_name}
//         });
//     } catch (err) {
//         console.error('发布笔记错误:', err);
//         res.status(500).json({ success: false, message: '发布失败' });
//     }
// });

// --- 发布新笔记 (含多对多标签支持) ---
router.post('/', authenticateToken, async (req, res) => {
    const username = req.user.username; 
    const { title, content, lat, lng, visibility, location_name, tags } = req.body;

    const cleanTitle = xss(title);      
    const cleanContent = content;       
    const safeVisibility = visibility || 'public';
    const clean_location_name = xss(location_name);

    console.log(`[发布笔记] 用户 ${username} 正在发布笔记...`);

    // ⚡️ 核心：从连接池获取独立连接，开启事务
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        // 1. 插入笔记
        const sql = 'INSERT INTO notes (username, title, content, lat, lng, visibility, location_name) VALUES (?, ?, ?, ?, ?, ?, ?)';
        const [result] = await connection.query(sql, [username, cleanTitle, cleanContent, lat, lng, safeVisibility, clean_location_name]);
        const newNoteId = result.insertId;

        // 2. 处理标签 (如果前端传了非空数组)
        if (Array.isArray(tags) && tags.length > 0) {
            const uniqueTags = [...new Set(tags)]; // 去重

            for (const tagName of uniqueTags) {
                const cleanTagName = xss(tagName.trim());
                if (!cleanTagName) continue;

                // 2.1 插入新标签或增加现有标签的热度
                const [tagResult] = await connection.query(
                    `INSERT INTO tags (name, usage_count) VALUES (?, 1)
                     ON DUPLICATE KEY UPDATE 
                     id = LAST_INSERT_ID(id), 
                     usage_count = usage_count + 1`,
                    [cleanTagName]
                );
                
                // 2.2 建立多对多关联桥梁
                await connection.query(
                    `INSERT INTO note_tags (note_id, tag_id) VALUES (?, ?)`,
                    [newNoteId, tagResult.insertId]
                );
            }
        }

        // 3. 全部成功，提交事务！
        await connection.commit();
        console.log(`[发布成功] 用户 ${username} 发布笔记 ${newNoteId}`);

        res.json({ 
            success: true, 
            id: newNoteId, 
            message: '发布成功',
            note: { id: newNoteId, username, title, content, lat, lng, visibility: safeVisibility, location_name, tags }
        });

    } catch (err) {
        await connection.rollback(); // 💥 发生错误，时光倒流
        console.error('发布笔记错误:', err);
        res.status(500).json({ success: false, message: '发布失败，服务器回滚' });
    } finally {
        connection.release(); // 归还连接
    }
});


// --- 删除笔记 (与文件清理)---
// router.delete('/:id', authenticateToken, async (req,res) => { 
//     const noteId = parseInt(req.params.id);
//     const username = req.user.username; 

//     console.log(`[删除] 用户 ${username} 尝试删除笔记 ${noteId}`);

//     try {
//         const checkSql = 'SELECT * FROM notes WHERE id = ?';
//         const [results] = await db.query(checkSql, [noteId]);

//         if (results.length === 0) {
//             console.log('[失败] 数据库里找不到这条笔记！');
//             return res.status(404).json({ success: false, message: '笔记不存在' });
//         }

//         const note = results[0];
//         if (note.username !== username) {
//             console.log(`[拒绝] 权限不足。笔记归属: ${note.username}, 请求者: ${username}`);
//             return res.status(403).json({ success: false, message: '你无权删除这条笔记！' });
//         }

//         // --- 🧹 清理文件逻辑  ---
//         const regex = /\/uploads\/resources\/[\w\-\.\/]+/g;
//         const filePaths = note.content.match(regex); 

//         if (filePaths) {
//             filePaths.forEach(webPath => {
//                 const diskPath = path.join(__dirname, '..', webPath.substring(1));
//                 fs.unlink(diskPath, (err) => {
//                     if (err) console.error(`[清理失败] ${diskPath}:`, err.message);
//                     else console.log(`[清理成功] ${diskPath}`);
//                 });
//             });
//         }

//         const deleteSql = 'DELETE FROM notes WHERE id = ?';
//         await db.query(deleteSql, [noteId]);
        
//         console.log('[成功] 笔记已删除');
//         res.json({ success: true, message:'删除成功'});

//     } catch (err) {
//         console.error('[错误] 删除流程报错:', err);
//         res.status(500).json({ success: false, message: '服务器错误'});
//     }
// });

// --- 删除笔记 (含多对多标签热度扣减 & 物理文件清理) ---
router.delete('/:id', authenticateToken, async (req, res) => { 
    const noteId = parseInt(req.params.id);
    const username = req.user.username; 

    console.log(`[删除] 用户 ${username} 尝试彻底删除笔记 ${noteId}`);

    // ⚡️ 1. 从连接池获取专属连接，准备开启事务
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        // ⚡️ 2. 鉴权，顺便把笔记正文拿出来（为了等会儿删图片）
        // 加上 FOR UPDATE 锁，防止删除期间有别人在修改它
        const checkSql = 'SELECT * FROM notes WHERE id = ? FOR UPDATE';
        const [results] = await connection.query(checkSql, [noteId]);

        if (results.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: '笔记不存在' });
        }

        const note = results[0];
        if (note.username !== username) {
            await connection.rollback();
            console.log(`[拒绝] 权限不足。笔记归属: ${note.username}, 请求者: ${username}`);
            return res.status(403).json({ success: false, message: '你无权删除这条笔记！' });
        }

        // ⚡️ 3. 核心新增：扣减相关标签的“热度 (usage_count)”
        // 逻辑：通过子查询找到这篇笔记关联的所有 tag_id，然后把它们的热度减 1。
        // 使用 GREATEST(..., 0) 是为了防止出现负数 BUG。
        await connection.query(
            `UPDATE tags SET usage_count = GREATEST(usage_count - 1, 0) 
             WHERE id IN (SELECT tag_id FROM note_tags WHERE note_id = ?)`,
            [noteId]
        );

        // ⚡️ 4. 处决笔记本体
        // 注意：因为我们在建表时写了 FOREIGN KEY ... ON DELETE CASCADE
        // 所以这里只要 notes 表里的记录一删，note_tags 表里的关联记录会被 MySQL 自动瞬间清空！
        const deleteSql = 'DELETE FROM notes WHERE id = ?';
        await connection.query(deleteSql, [noteId]);
        
        // ⚡️ 5. 数据库操作完美无瑕，提交事务！
        await connection.commit();
        console.log(`[成功] 笔记 ${noteId} 的数据库记录及标签桥梁已彻底抹除`);

        // ⚡️ 6. 数据库落袋为安后，再来放心大胆地清理硬盘上的图片
        // 保持你原本极其优秀的正则清理逻辑不变
        const regex = /\/uploads\/resources\/[\w\-\.\/]+/g;
        const filePaths = note.content ? note.content.match(regex) : null; 

        if (filePaths) {
            filePaths.forEach(webPath => {
                const diskPath = path.join(__dirname, '..', webPath.substring(1));
                fs.unlink(diskPath, (err) => {
                    if (err) console.error(`[文件清理失败] ${diskPath}:`, err.message);
                    else console.log(`[文件清理成功] 幽灵文件已销毁: ${diskPath}`);
                });
            });
        }

        res.json({ success: true, message: '删除成功' });

    } catch (err) {
        // 💥 遇到任何报错（比如断网），直接撤销刚才所有的 SQL 操作
        await connection.rollback();
        console.error('[错误] 删除流程引发致命报错，已回滚:', err);
        res.status(500).json({ success: false, message: '服务器内部错误' });
    } finally {
        // 归还数据库连接
        connection.release();
    }
});

// --- 修改笔记 ---
// router.put('/:id', authenticateToken, async (req,res) => {
//     const noteId = parseInt(req.params.id);
//     const username = req.user.username; 
//     const { title, content, visibility, location_name } = req.body; 

//     console.log(`[修改请求]用户 ${username} 尝试修改笔记 ${noteId}`);

//     const cleanTitle = xss(title);
//     const cleanContent = content;       //暂时将清洗交给前端DOMPurify

//     try {
//         const checkSql = 'SELECT username FROM notes WHERE id = ?';
//         // ⚡️ 修改点 3: await 查询鉴权
//         const [results] = await db.query(checkSql, [noteId]);
        
//         if (results.length === 0) {
//             return res.status(404).json({ success: false, message: '笔记不存在'});
//         }

//         if (results[0].username !== username) {
//             return res.status(403).json({ success: false, message: '无权限修改笔记'});
//         }

//         const updateSql = 'UPDATE notes SET title = ?, content = ?, visibility = ?, location_name = ? WHERE id = ?';
//         await db.query(updateSql, [cleanTitle, cleanContent, visibility, location_name || null, noteId]);
        
//         console.log('[成功]笔记内容已更新');
//         res.json({ success: true, message: '更新成功'});

//     } catch (err) {
//         console.error('更新流程报错:', err);
//         res.status(500).json({ success: false, message: '服务器内部错误'});
//     }
// });


// --- 修改笔记 (含标签热度修正) ---
router.put('/:id', authenticateToken, async (req,res) => {
    const noteId = parseInt(req.params.id);
    const username = req.user.username; 
    const { title, content, visibility, location_name, tags } = req.body; 

    const cleanTitle = xss(title);
    const cleanContent = content;       

    console.log(`[修改请求]用户 ${username} 尝试修改笔记 ${noteId}`);

    // ⚡️ 开启事务
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        // 1. 鉴权
        const checkSql = 'SELECT username FROM notes WHERE id = ? FOR UPDATE'; // 加上锁，防止并发修改
        const [results] = await connection.query(checkSql, [noteId]);
        
        if (results.length === 0) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: '笔记不存在'});
        }
        if (results[0].username !== username) {
            await connection.rollback();
            return res.status(403).json({ success: false, message: '无权限修改笔记'});
        }

        // 2. 更新笔记主体
        const updateSql = 'UPDATE notes SET title = ?, content = ?, visibility = ?, location_name = ? WHERE id = ?';
        await connection.query(updateSql, [cleanTitle, cleanContent, visibility, location_name || null, noteId]);

        // 3. 重置标签逻辑 (暴力美学：先拆旧桥，再建新桥)
        if (tags !== undefined) { // 只有前端明确传了 tags 字段才处理
            // 3.1 找到目前关联的标签，将其热度全部 -1
            await connection.query(
                `UPDATE tags SET usage_count = usage_count - 1 
                 WHERE id IN (SELECT tag_id FROM note_tags WHERE note_id = ?)`, 
                [noteId]
            );
            
            // 3.2 炸毁所有关于这篇笔记的旧桥梁
            await connection.query('DELETE FROM note_tags WHERE note_id = ?', [noteId]);

            // 3.3 重新建设新桥梁和新标签 (同 POST 逻辑)
            if (Array.isArray(tags) && tags.length > 0) {
                const uniqueTags = [...new Set(tags)];
                for (const tagName of uniqueTags) {
                    const cleanTagName = xss(tagName.trim());
                    if (!cleanTagName) continue;

                    const [tagResult] = await connection.query(
                        `INSERT INTO tags (name, usage_count) VALUES (?, 1)
                         ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), usage_count = usage_count + 1`,
                        [cleanTagName]
                    );
                    await connection.query('INSERT INTO note_tags (note_id, tag_id) VALUES (?, ?)', [noteId, tagResult.insertId]);
                }
            }
        }

        await connection.commit();
        res.json({ success: true, message: '更新成功'});

    } catch (err) {
        await connection.rollback();
        console.error('更新流程报错:', err);
        res.status(500).json({ success: false, message: '服务器内部错误'});
    } finally {
        connection.release();
    }
});

module.exports = router;