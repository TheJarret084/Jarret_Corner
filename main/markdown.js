function escapeHtml(text) {
    return String(text ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    }[character]));
}

function safeUrl(url) {
    const value = String(url ?? '').trim();
    if (!value) return '#';
    if (/^(https?:|mailto:|tel:)/i.test(value)) return value;
    if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return '#';
    return value;
}

function renderInlineMarkdown(text) {
    const codes = [];
    let output = String(text ?? '').replace(/`([^`]+)`/g, (_, code) => {
        codes.push(`<code>${escapeHtml(code)}</code>`);
        return `\u0000${codes.length - 1}\u0000`;
    });

    output = escapeHtml(output);

    output = output.replace(/!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+)\)/g, (_, alt, url) =>
        `<img src="${safeUrl(url)}" alt="${alt}" loading="lazy">`
    );

    output = output.replace(/\[([^\]]+)\]\(((?:[^()]|\([^()]*\))+)\)/g, (_, label, url) => {
        const href = safeUrl(url);
        const external = /^https?:\/\//i.test(href);
        return `<a href="${href}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${label}</a>`;
    });

    output = output.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    output = output.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    output = output.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    output = output.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    output = output.replace(/(^|[^_\w])_([^_\n]+)_(?=[^\w]|$)/g, '$1<em>$2</em>');

    return output.replace(/\u0000(\d+)\u0000/g, (_, index) => codes[Number(index)]);
}

function renderMarkdown(text) {
    if (text === undefined || text === null) return '';

    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    const html = [];
    let index = 0;

    const isBlank = line => !line.trim();
    const isBlockStart = line =>
        /^```/.test(line) ||
        /^#{1,4}\s+/.test(line) ||
        /^>\s?/.test(line) ||
        /^\s*[-*+]\s+/.test(line) ||
        /^\s*\d+[.)]\s+/.test(line) ||
        /^(\s*[-*_]\s*){3,}$/.test(line);

    while (index < lines.length) {
        const line = lines[index];

        if (isBlank(line)) {
            index++;
            continue;
        }

        const fence = line.match(/^```\s*([\w-]*)\s*$/);
        if (fence) {
            const code = [];
            index++;
            while (index < lines.length && !/^```\s*$/.test(lines[index])) {
                code.push(lines[index]);
                index++;
            }
            index++;
            const language = fence[1] ? ` class="language-${escapeHtml(fence[1])}"` : '';
            html.push(`<pre><code${language}>${escapeHtml(code.join('\n'))}</code></pre>`);
            continue;
        }

        const heading = line.match(/^(#{1,4})\s+(.+)$/);
        if (heading) {
            const level = heading[1].length;
            html.push(`<h${level}>${renderInlineMarkdown(heading[2])}</h${level}>`);
            index++;
            continue;
        }

        if (/^(\s*[-*_]\s*){3,}$/.test(line)) {
            html.push('<hr>');
            index++;
            continue;
        }

        if (/^>\s?/.test(line)) {
            const quote = [];
            while (index < lines.length && /^>\s?/.test(lines[index])) {
                quote.push(lines[index].replace(/^>\s?/, ''));
                index++;
            }
            html.push(`<blockquote>${renderMarkdown(quote.join('\n'))}</blockquote>`);
            continue;
        }

        if (/^\s*[-*+]\s+/.test(line)) {
            const items = [];
            while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index])) {
                items.push(lines[index].replace(/^\s*[-*+]\s+/, ''));
                index++;
            }
            html.push(`<ul>${items.map(item => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</ul>`);
            continue;
        }

        if (/^\s*\d+[.)]\s+/.test(line)) {
            const items = [];
            while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) {
                items.push(lines[index].replace(/^\s*\d+[.)]\s+/, ''));
                index++;
            }
            html.push(`<ol>${items.map(item => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</ol>`);
            continue;
        }

        const paragraph = [line];
        index++;
        while (index < lines.length && !isBlank(lines[index]) && !isBlockStart(lines[index])) {
            paragraph.push(lines[index]);
            index++;
        }
        html.push(`<p>${paragraph.map(renderInlineMarkdown).join('<br>')}</p>`);
    }

    return html.join('\n');
}
