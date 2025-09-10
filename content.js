/* content.js - 注入在 https://www.zhihu.com/people/* 页 */
(function () {
  // 防重复加载保护：同一页面只初始化一次
  if (window.__ZAE_LOADED) {
    return;
  }
  window.__ZAE_LOADED = true;

  // 防重入：同一标签页仅允许一次抓取会话
  let __zhihuAnswersExporting = false;
  // 单次导出下载锁：避免重复触发下载
  let __zhihuAnswersDownloaded = false;

  // 进度浮层 UI
  function ensureProgressRoot() {
    let root = document.getElementById("zhihu-answers-exporter-progress");
    if (!root) {
      root = document.createElement("div");
      root.id = "zhihu-answers-exporter-progress";
      root.style.cssText = [
        "position:fixed",
        "top:16px",
        "right:16px",
        "z-index:2147483647",
        "background:rgba(0,0,0,0.75)",
        "color:#fff",
        "padding:12px 14px",
        "border-radius:8px",
        "font-size:12px",
        "line-height:1.4",
        "max-width:280px",
        "box-shadow:0 4px 14px rgba(0,0,0,0.3)",
        "backdrop-filter:saturate(180%) blur(6px)"
      ].join(";");
      root.innerHTML = `
        <div style="font-weight:600;margin-bottom:6px;">知乎回答导出</div>
        <div id="zae-text" style="margin-bottom:8px;">准备中...</div>
        <div style="width:240px;height:6px;background:rgba(255,255,255,0.2);border-radius:4px;overflow:hidden;">
          <div id="zae-bar" style="height:100%;width:0%;background:#4da3ff;transition:width .2s ease;"></div>
        </div>
        <div id="zae-sub" style="opacity:.85;margin-top:6px;"></div>
      `;
      document.documentElement.appendChild(root);
    }
    return root;
  }
  function updateProgressUI({ text, sub, ratio }) {
    const root = ensureProgressRoot();
    const t = root.querySelector("#zae-text");
    const b = root.querySelector("#zae-bar");
    const s = root.querySelector("#zae-sub");
    if (t && typeof text === "string") t.textContent = text;
    if (s && typeof sub === "string") s.textContent = sub;
    if (b && typeof ratio === "number") {
      const pct = Math.max(0, Math.min(1, ratio)) * 100;
      b.style.width = pct.toFixed(2) + "%";
    }
  }
  function removeProgressUISoon(delay = 3000) {
    const root = document.getElementById("zhihu-answers-exporter-progress");
    if (!root) return;
    setTimeout(() => root.remove(), delay);
  }
  function extractUidFromUrl(u) {
    try {
      const url = new URL(u);
      // 路径形如 /people/{uid} 或 /people/{uid}/answers...
      const m = url.pathname.match(/^\/people\/([^/]+)(?:\/.*)?$/);
      return m ? decodeURIComponent(m[1]) : null;
    } catch {
      return null;
    }
  }

  function delay(ms) {
    return new Promise((res) => setTimeout(res, ms));
  }

  // 简易 HTML -> Markdown 转换（常用标签覆盖）
  function htmlToMarkdown(html) {
    if (!html || typeof html !== "string") return "";
    // 预处理：去除多余空白
    let s = html
      .replace(/\r\n/g, "\n")
      .replace(/\u00A0/g, " ")
      .replace(/<\s*br\s*\/?\s*>/gi, "\n")
      .replace(/<\s*p\s*>/gi, "\n\n")
      .replace(/<\s*\/\s*p\s*>/gi, "\n\n");

    // 代码块与行内代码
    s = s.replace(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi, (m, g1) => {
      const code = g1.replace(/</g, "<").replace(/>/g, ">").replace(/&/g, "&");
      return "\n```\n" + code.trim() + "\n```\n";
    });
    s = s.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (m, g1) => {
      const code = g1.replace(/</g, "<").replace(/>/g, ">").replace(/&/g, "&");
      return "`" + code.trim() + "`";
    });

    // 标题
    for (let i = 6; i >= 1; i--) {
      const re = new RegExp(`<h${i}[^>]*>([\\s\\S]*?)<\\/h${i}>`, "gi");
      s = s.replace(re, (m, g1) => "\n" + "#".repeat(i) + " " + g1.replace(/<[^>]+>/g, "").trim() + "\n");
    }

    // 粗体/斜体/删除线
    s = s.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**");
    s = s.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, "*$2*");
    s = s.replace(/<del[^>]*>([\s\S]*?)<\/del>/gi, "~~$1~~");

    // 链接与图片
    s = s.replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (m, href, text) => {
      const t = text.replace(/<[^>]+>/g, "").trim() || href;
      return `[${t}](${href})`;
    });
    s = s.replace(/<img[^>]*src="([^"]+)"[^>]*alt="([^"]*)"[^>]*>/gi, "![$2]($1)");
    s = s.replace(/<img[^>]*src="([^"]+)"[^>]*>/gi, "![]($1)");

    // 列表
    // 有序
    s = s.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (m, inner) => {
      let i = 1;
      const lines = inner
        .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, () => (i++) + ". $1\n")
        .replace(/<[^>]+>/g, "");
      return "\n" + lines + "\n";
    });
    // 无序
    s = s.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (m, inner) => {
      const lines = inner
        .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "- $1\n")
        .replace(/<[^>]+>/g, "");
      return "\n" + lines + "\n";
    });

    // 引用
    s = s.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (m, inner) => {
      const txt = inner.replace(/<[^>]+>/g, "").trim().split("\n").map(l => "> " + l.trim()).join("\n");
      return "\n" + txt + "\n";
    });

    // 表格（简单转为纯文本，行以 | 分隔）
    s = s.replace(/<table[^>]*>[\s\S]*?<\/table>/gi, (m) => {
      const rows = [];
      m.replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (mm, r) => {
        const cells = [];
        r.replace(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi, (mmm, c) => {
          cells.push(c.replace(/<[^>]+>/g, "").trim());
          return "";
        });
        rows.push("| " + cells.join(" | ") + " |");
        return "";
      });
      return "\n" + rows.join("\n") + "\n";
    });

    // 清理残留标签和实体
    s = s.replace(/<[^>]+>/g, "");
    s = s.replace(/&nbsp;/g, " ")
         .replace(/&/g, "&")
         .replace(/</g, "<")
         .replace(/>/g, ">")
         .replace(/"/g, "\"")
         .replace(/&#39;/g, "'");

    // 合并多余空行
    s = s.replace(/\n{3,}/g, "\n\n").trim();
    return s;
  }

  async function fetchJson(url, tryCount = 0) {
    // 统一规范 URL：强制 https，去掉空白
    try {
      const u0 = new URL(url.trim());
      if (u0.protocol === "http:") u0.protocol = "https:";
      url = u0.toString();
    } catch {}

    try {
      const resp = await fetch(url, {
        credentials: "include",
        // keepalive: true // 如需在页面卸载时继续请求可开启
        headers: {
          "accept": "application/json, text/plain, */*",
          "x-requested-with": "fetch",
          "referer": location.href,
          "sec-fetch-site": "same-origin",
          "sec-fetch-mode": "cors",
          "sec-fetch-dest": "empty",
          "accept-language": navigator.language || "zh-CN,zh;q=0.9,en;q=0.8",
          "user-agent": navigator.userAgent
        }
      });
      if (!resp.ok) {
        // 针对性错误提示
        if (resp.status === 401 || resp.status === 403) {
          throw new Error(`鉴权失败(HTTP ${resp.status})，请确认已登录知乎并在同一标签页访问。`);
        }
        if (resp.status === 429) {
          throw new Error("请求过于频繁(429)，请稍后再试或增大抓取间隔。");
        }
        throw new Error(`HTTP ${resp.status} for ${url}`);
      }
      return await resp.json();
    } catch (e) {
      if (tryCount < 3) {
        // 指数退避
        const backoff = 500 * Math.pow(2, tryCount) + Math.floor(Math.random() * 300);
        await delay(backoff);
        return fetchJson(url, tryCount + 1);
      }
      // 最终失败
      throw e instanceof Error ? e : new Error(String(e));
    }
  }

  function buildInitialApi(uid) {
    // 基于用户提供的 include 参数；可以按需精简
    const include = "data%5B%2A%5D.is_normal%2Cadmin_closed_comment%2Creward_info%2Cis_collapsed%2Cannotation_action%2Cannotation_detail%2Ccollapse_reason%2Ccollapsed_by%2Csuggest_edit%2Ccomment_count%2Ccan_comment%2Ccontent%2Ceditable_content%2Cattachment%2Cvoteup_count%2Creshipment_settings%2Ccomment_permission%2Ccreated_time%2Cupdated_time%2Creview_info%2Cexcerpt%2Cpaid_info%2Creaction_instruction%2Cis_labeled%2Clabel_info%2Crelationship.is_authorized%2Cvoting%2Cis_author%2Cis_thanked%2Cis_nothelp%3Bdata%5B%2A%5D.vessay_info%3Bdata%5B%2A%5D.author.badge%5B%3F%28type%3Dbest_answerer%29%5D.topics%3Bdata%5B%2A%5D.author.kvip_info%3Bdata%5B%2A%5D.author.vip_info%3Bdata%5B%2A%5D.question.has_publishing_draft%2Crelationship";
    const base = `https://www.zhihu.com/api/v4/members/${encodeURIComponent(uid)}/answers`;
    const limit = 20;
    const offset = 0;
    return `${base}?sort_by=created&ws_qiangzhisafe=0&include=${include}&limit=${limit}&offset=${offset}`;
  }

  async function collectAllAnswers(uid) {
    const results = [];
    const seenIds = new Set(); // 去重
    let nextUrl = buildInitialApi(uid);
    let page = 0;
    let lastOffset = -1; // 记录上次请求的 offset，防止重复
    let totals = null; // 来自 paging.totals 的总条数
    let totalPages = null; // 由 totals 与 limit 推算

    while (nextUrl) {
      // 解析当前待请求的 offset/limit
      let requestUrl = nextUrl;
      let limitNow = 20, offsetNow = 0;
      try {
        const u = new URL(requestUrl);
        limitNow = Number(u.searchParams.get("limit") || "20");
        offsetNow = Number(u.searchParams.get("offset") || "0");
        // 如果与上一轮 offset 相同，则先推进 offset 再请求，避免重复
        if (offsetNow === lastOffset) {
          u.searchParams.set("offset", String(offsetNow + limitNow));
          requestUrl = u.toString();
          offsetNow = offsetNow + limitNow;
        }
      } catch {}
      // 更新 lastOffset，表示本轮将要请求的页
      lastOffset = offsetNow;

      // 如果已知 totals，则用精确总页数来计算进度；否则用保守估算
      const ratio = (totalPages && totalPages > 0) ? Math.min(1, (page) / totalPages) : Math.min(1, page / 100);
      const subText = (totals != null) ? `已收集 ${results.length}/${totals} 条答案` : `已收集 ${results.length} 条答案`;
      updateProgressUI({
        text: `正在抓取：第 ${page + 1} 页，共 ${totalPages} 页（offset=${offsetNow}, limit=${limitNow}）`,
        sub: subText,
        ratio
      });
      chrome.runtime.sendMessage({ type: "EXPORT_PROGRESS", text: String(page + 1) }).catch(() => {});

      const json = await fetchJson(requestUrl);
      if (Array.isArray(json.data)) {
        for (const item of json.data) {
          // 为每条回答添加 markdown 字段（由 HTML content 转换）
          try {
            if (item && typeof item.content === "string") {
              item.markdown = htmlToMarkdown(item.content);
            }
          } catch {}
          const id = item && (item.id || item.answer_id);
          if (id != null) {
            if (!seenIds.has(id)) {
              seenIds.add(id);
              results.push(item);
            }
          } else {
            results.push(item);
          }
        }
      }
      // 首次拿到 totals 时，计算总页数，用于后续精确进度
      if (json.paging && totals == null) {
        const t = Number(json.paging.totals);
        if (!Number.isNaN(t) && t >= 0) {
          totals = t;
          totalPages = Math.max(1, Math.ceil(t / Math.max(1, limitNow)));
        }
      }
      // 优先遵循 paging
      if (json.paging) {
        if (json.paging.is_end) {
          const finalSub = (totals != null) ? `总计 ${results.length}/${totals} 条答案` : `总计 ${results.length} 条答案`;
          updateProgressUI({ text: "抓取完成", sub: finalSub, ratio: 1 });
          break;
        }
        // 优先使用 offset/limit 递增；仅当 paging.next 的 offset 更大时才采用 next
        nextUrl = null;
        try {
          const nextFromPaging = json.paging.next || null;
          let nextOffsetFromPaging = -1;
          if (nextFromPaging) {
            // 规范化
            let n = nextFromPaging;
            if (/^\/\//.test(n)) n = "https:" + n;
            else if (/^\//.test(n)) n = location.origin + n;
            const nu = new URL(n);
            if (nu.protocol === "http:") nu.protocol = "https:";
            nextOffsetFromPaging = Number(nu.searchParams.get("offset") || "-1");
            // 仅当比当前 offset 大时采用
            if (!Number.isNaN(nextOffsetFromPaging) && nextOffsetFromPaging > offsetNow) {
              nextUrl = nu.toString();
            }
          }
          if (!nextUrl) {
            // 自行推进 offset
            const u = new URL(requestUrl);
            const limit = Number(u.searchParams.get("limit") || "20");
            const offset = Number(u.searchParams.get("offset") || "0");
            u.searchParams.set("offset", String(offset + limit));
            nextUrl = u.toString();
          }
        } catch {
          // 失败则尝试用 offset 推进
          try {
            const u = new URL(requestUrl);
            const limit = Number(u.searchParams.get("limit") || "20");
            const offset = Number(u.searchParams.get("offset") || "0");
            u.searchParams.set("offset", String(offset + limit));
            nextUrl = u.toString();
          } catch {
            nextUrl = null;
          }
        }
        // 空页保护
        if (!json.data || json.data.length === 0) {
          const finalSub = (totals != null) ? `总计 ${results.length}/${totals} 条答案` : `总计 ${results.length} 条答案`;
          updateProgressUI({ text: "抓取完成", sub: finalSub, ratio: 1 });
          nextUrl = null;
        }
      } else {
        // 回退策略：如果没有 paging，则尝试解析 limit/offset 递增
        try {
          const u = new URL(nextUrl);
          const limit = Number(u.searchParams.get("limit") || "20");
          const offset = Number(u.searchParams.get("offset") || "0");
          const newOffset = offset + limit;
          u.searchParams.set("offset", String(newOffset));
          nextUrl = u.toString();
          // 若本次返回为空，则结束
          if (!json.data || json.data.length === 0) {
            break;
          }
        } catch {
          break;
        }
      }

      page += 1;
      // 轻微延迟，降低触发风控概率
      const jitter = 300 + Math.floor(Math.random() * 500);
      await delay(jitter);
    }

    return results;
  }

  // 前端兜底下载：确保即使后台失败也能手动触发保存
  function fallbackDownload(filename, data) {
    if (__zhihuAnswersDownloaded) {
      return; // 已经下载过，直接跳过
    }
    __zhihuAnswersDownloaded = true;
    try {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || "answers.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      console.error("fallbackDownload error:", e);
    }
  }

  async function startExport() {
    const uid = extractUidFromUrl(location.href);
    if (!uid) {
      alert("未能从当前URL中提取到 uid，请在 https://www.zhihu.com/people/{uid} 页面重试。");
      return;
    }
    try {
      if (__zhihuAnswersExporting) {
        // 正在抓取中：仅更新浮层，不弹窗干扰；不重置任何锁
        ensureProgressRoot();
        updateProgressUI({ text: "已在抓取中…", sub: "请稍候完成后再试", ratio: 0 });
        return;
      }
      __zhihuAnswersExporting = true;
      __zhihuAnswersDownloaded = false; // 仅在确实开始一次抓取时重置下载锁

      ensureProgressRoot();
      updateProgressUI({ text: "准备抓取...", sub: "初始化", ratio: 0 });

      const data = await collectAllAnswers(uid);

      // 直接前端下载，不再尝试后台
      const filename = `answers_${uid}.json`;
      updateProgressUI({ text: "已触发下载", sub: `文件：${filename}`, ratio: 1 });
      fallbackDownload(filename, data); // 下载锁保证只执行一次
      removeProgressUISoon(4000);
    } catch (e) {
      console.error(e);
      let msg = e && e.message ? e.message : String(e);
      if (/Failed to fetch/i.test(msg)) {
        msg = "网络或跨域失败(可能被浏览器或站点拦截)。请确认已登录知乎，并在用户主页点击扩展；如仍失败请降低抓取速度或刷新页面重试。";
      }
      updateProgressUI({ text: "抓取失败", sub: msg, ratio: 1 });
    } finally {
      __zhihuAnswersExporting = false;
    }
  }

  // 仅监听启动消息（不再处理后台下载事件）
  chrome.runtime.onMessage.addListener((msg, _sender, _sendResp) => {
    if (msg && msg.type === "START_EXPORT") {
      if (__zhihuAnswersExporting) {
        ensureProgressRoot();
        updateProgressUI({ text: "已在抓取中…", sub: "请稍候完成后再试", ratio: 0 });
        return;
      }
      startExport();
    }
  });
})();