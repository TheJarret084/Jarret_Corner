const $ = id => document.getElementById(id);
const cache = new Map();
const rutas = {
    bio: './main/Bio.json',
    proyectos: './main/Corner.json',
    extras: './main/Extras.json',
    logs: './main/CornerLogs.json'
};

async function cargarJSON(ruta) {
    if (!cache.has(ruta)) {
        const solicitud = (async () => {
            const respuesta = await fetch(new URL(ruta, document.baseURI), { cache: 'no-store' });
            if (!respuesta.ok) throw new Error(`${ruta} (${respuesta.status})`);
            return respuesta.json();
        })();
        cache.set(ruta, solicitud);
    }
    try {
        return await cache.get(ruta);
    } catch (error) {
        cache.delete(ruta);
        throw error;
    }
}

function crear(etiqueta, texto, clase) {
    const nodo = document.createElement(etiqueta);
    if (texto !== undefined && texto !== null) nodo.textContent = texto;
    if (clase) nodo.className = clase;
    return nodo;
}

function agregarMarkdown(contenedor, texto, clase) {
    if (texto === undefined || texto === null || texto === '') return;
    const bloque = crear('div', null, clase ? `md ${clase}` : 'md');
    bloque.innerHTML = renderMarkdown(texto);
    contenedor.append(bloque);
}

function enlace(datos) {
    const a = crear('a', datos.texto || datos.botonTexto || 'Abrir', 'card-link');
    a.href = datos.url || '#';
    if (/^https?:\/\//i.test(a.href)) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
    }
    return a;
}

function tarjeta(item) {
    const card = crear('article', null, 'card');
    const titulo = crear('h3');
    titulo.innerHTML = renderInlineMarkdown(item.titulo || 'Sin título');
    card.append(titulo);
    if (item.descripcion) {
        const descripcion = crear('p');
        descripcion.innerHTML = renderInlineMarkdown(item.descripcion);
        card.append(descripcion);
    }
    if (item.url) card.append(enlace({ texto: item.botonTexto || item.texto, url: item.url }));
    return card;
}

function renderBio(data) {
    const contenedor = $('vista-contenido');

    if (data.titulo) {
        const titulo = contenedor.querySelector('h2');
        if (titulo) titulo.innerHTML = renderInlineMarkdown(data.titulo);
        document.title = `${data.titulo} · Jarret Corner`;
    }

    if (data.etiquetas?.length) {
        const etiquetas = crear('div', null, 'bio-tags');
        data.etiquetas.forEach(etiqueta => etiquetas.append(crear('span', etiqueta, 'bio-tag')));
        contenedor.append(etiquetas);
    }

    const contenido = data.markdown;

    if (contenido !== undefined && contenido !== null && contenido !== '') {
        const bio = crear('div', null, 'md bio-md');
        bio.innerHTML = Array.isArray(contenido)
            ? contenido.map(bloque => renderMarkdown(bloque)).join('\n')
            : renderMarkdown(contenido);
        contenedor.append(bio);
        return;
    }

    agregarMarkdown(contenedor, data.intro, 'bio-intro');

    (data.secciones || []).forEach(seccion => {
        const titulo = crear('h3', null, 'group-title');
        if (seccion.icono) titulo.append(crear('span', seccion.icono, 'group-icon'));
        const nombre = crear('span');
        nombre.innerHTML = renderInlineMarkdown(seccion.titulo || '');
        titulo.append(nombre);
        contenedor.append(titulo);

        if (seccion.subtitulo) {
            const subtitulo = crear('p', null, 'section-subtitle');
            subtitulo.innerHTML = renderInlineMarkdown(seccion.subtitulo);
            contenedor.append(subtitulo);
        }

        agregarMarkdown(contenedor, seccion.markdown);
        (seccion.parrafos || []).forEach(parrafo => agregarMarkdown(contenedor, parrafo));

        if (seccion.texto?.length) {
            const lista = document.createElement('ul');
            seccion.texto.forEach(texto => {
                const item = document.createElement('li');
                item.innerHTML = renderInlineMarkdown(texto);
                lista.append(item);
            });
            contenedor.append(lista);
        }

        if (seccion.cita) {
            const cita = document.createElement('blockquote');
            cita.innerHTML = renderMarkdown(seccion.cita);
            contenedor.append(cita);
        }

        if (seccion.enlaces?.length) {
            const grid = crear('div', null, 'cards');
            seccion.enlaces.forEach(item => grid.append(tarjeta({ titulo: item.texto, url: item.url, texto: `Ver ${item.texto}` })));
            contenedor.append(grid);
        }
    });

    agregarMarkdown(contenedor, data.nota, 'bio-note');
}

function renderProyectos(data) {
    const contenedor = $('vista-contenido');
    const grupos = [
        ['laboratorio', 'Laboratorio'],
        ['beta', 'Beta (todavía en pruebas)']
    ];
    grupos.forEach(([key, titulo]) => {
        const grupo = data.data?.[key];
        if (!grupo) return;
        contenedor.append(crear('h3', titulo, 'group-title'));
        (grupo.contenido || []).forEach(texto => agregarMarkdown(contenedor, texto));
        const grid = crear('div', null, 'cards');
        (grupo.opciones || []).forEach(item => grid.append(tarjeta(item)));
        if (grid.childElementCount) contenedor.append(grid);
    });
}

function renderExtras(data) {
    const contenedor = $('vista-contenido');
    agregarMarkdown(contenedor, data.descripcion);
    const grid = crear('div', null, 'cards');
    (data.items || []).forEach(item => grid.append(tarjeta(item)));
    contenedor.append(grid);
}

function formatearFecha(fecha) {
    const date = new Date(fecha);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' });
}

function renderLogs(data) {
    const contenedor = $('vista-contenido');
    const lista = crear('div', null, 'logs');
    (Array.isArray(data) ? data : []).forEach(log => {
        const card = crear('article', null, `card log-card${log.important ? ' important' : ''}`);
        const titulo = crear('h3');
        titulo.innerHTML = renderInlineMarkdown(log.title || 'Sin título');
        card.append(titulo);
        const meta = [log.version, formatearFecha(log.date)].filter(Boolean).join(' · ');
        if (meta) card.append(crear('p', meta, 'log-meta'));
        agregarMarkdown(card, log.body, 'log-body');
        if (log.tags?.length) card.append(crear('p', log.tags.map(tag => `#${tag}`).join(' '), 'log-tags'));
        lista.append(card);
    });
    if (!lista.childElementCount) lista.append(crear('p', 'No hay actualizaciones para mostrar.'));
    contenedor.append(lista);
}

async function abrir(seccion) {
    if (!rutas[seccion]) return;
    $('inicio').hidden = true;
    $('vista').hidden = false;
    marcarNavegacion(seccion);
    const contenedor = $('vista-contenido');
    contenedor.replaceChildren();
    const titulos = { bio: 'Sobre mí', proyectos: 'Proyectos', extras: 'Extras', logs: 'Actualizaciones' };
    contenedor.append(crear('h2', titulos[seccion]));
    document.title = `${titulos[seccion]} · Jarret Corner`;
    const estado = crear('p', 'Cargando la vara...', 'loading-text');
    contenedor.append(estado);
    try {
        const data = await cargarJSON(rutas[seccion]);
        estado.remove();
        if (seccion === 'bio') renderBio(data);
        if (seccion === 'proyectos') renderProyectos(data);
        if (seccion === 'extras') renderExtras(data);
        if (seccion === 'logs') renderLogs(data);
    } catch (error) {
        estado.textContent = `No pude cargar ${rutas[seccion]}. Revisa que el JSON exista y tenga formato válido. (${error.message})`;
        estado.classList.add('error');
        console.error(error);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function volver() {
    $('vista').hidden = true;
    $('inicio').hidden = false;
    marcarNavegacion(null);
    document.title = 'Jarret Corner';
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function marcarNavegacion(seccion) {
    document.querySelectorAll('.wiki-nav [data-section], .wiki-nav [data-home]').forEach(enlace => {
        const activo = seccion ? enlace.dataset.section === seccion : enlace.hasAttribute('data-home');
        if (activo) enlace.setAttribute('aria-current', 'page');
        else enlace.removeAttribute('aria-current');
    });
}

function esEnlaceExterno(url) {
    try {
        return new URL(url, document.baseURI).origin !== location.origin;
    } catch {
        return false;
    }
}

async function cargarNav() {
    const nav = $('nav-bar');
    if (!nav) return;
    try {
        const data = await cargarJSON('./main/Corner.json');
        const opciones = (data.data?.nav || []).flatMap(item =>
            item.tipo === 'dropdown' ? (item.opciones || []) : [item]
        );
        nav.replaceChildren();
        opciones.forEach(op => {
            const a = crear('a', op.texto || op.titulo || 'Enlace');
            a.href = op.url || '#';
            if (esEnlaceExterno(a.href)) {
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
            }
            nav.append(a);
        });
    } catch (error) {
        console.warn('Corner.json no cargó; la navegación queda vacía.', error);
    }
}

async function cargarInicio() {
    try {
        const data = await cargarJSON('./main/Corner.json');
        const inicio = data.data?.inicio || {};

        const h1 = document.querySelector('.hero h1');
        const p = document.querySelector('.hero>p');
        if (h1 && inicio.saludo && inicio.nombre) {
            h1.innerHTML = `${renderInlineMarkdown(inicio.saludo)} <span>${renderInlineMarkdown(inicio.nombre)}</span>`;
        }
        if (p && inicio.frase) p.innerHTML = renderInlineMarkdown(inicio.frase);

        const etiquetas = $('hero-tags');
        if (etiquetas && Array.isArray(inicio.etiquetas)) {
            etiquetas.replaceChildren(...inicio.etiquetas.map(etiqueta => crear('span', etiqueta, 'tag')));
        }

        const entradas = $('entradas');
        if (entradas && Array.isArray(inicio.entradas)) {
            entradas.replaceChildren();
            inicio.entradas.forEach(item => {
                const boton = crear('button', null, 'entry');
                boton.dataset.section = item.id;
                if (item.numero) boton.append(crear('span', item.numero, 'entry-number'));
                if (item.icono) boton.append(crear('span', item.icono, 'entry-icon'));
                const titulo = crear('strong');
                titulo.innerHTML = renderInlineMarkdown(item.titulo || '');
                boton.append(titulo);
                const descripcion = crear('small');
                descripcion.innerHTML = renderInlineMarkdown(item.descripcion || '');
                boton.append(descripcion);
                boton.append(crear('span', '↗', 'arrow'));
                entradas.append(boton);
            });
        }

        const destacados = $('destacados');
        const seccionDestacados = $('destacados-section');
        if (destacados) {
            const laboratorio = data.data?.laboratorio?.opciones || [];
            const beta = data.data?.beta?.opciones || [];
            const marcados = [...laboratorio, ...beta].filter(item => item.destacado);
            const elegidos = (marcados.length ? marcados : laboratorio).slice(0, 3);
            destacados.replaceChildren(...elegidos.map(item => tarjeta(item)));
            if (seccionDestacados) seccionDestacados.hidden = elegidos.length === 0;
        }
    } catch (error) {
        console.warn('Corner.json no cargó; se queda el inicio de respaldo.', error);
    }
}

document.addEventListener('click', event => {
    const seccion = event.target.closest('[data-section]');
    const home = event.target.closest('[data-home]');
    if (seccion) abrir(seccion.dataset.section);
    else if (home) volver();
});

window.addEventListener('load', async () => {
    await Promise.all([cargarInicio(), cargarNav()]);
    marcarNavegacion(null);
    const pantalla = $('pantallaCarga');
    if (pantalla) pantalla.classList.add('hidden');
});
