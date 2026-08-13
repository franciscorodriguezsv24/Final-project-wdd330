/**
 * @file dom.js — a small, honest set of DOM helpers.
 *
 * Deliberately NOT a framework. There is no virtual DOM and no reactivity
 * here: just an element factory, query shorthands, and event delegation, which
 * between them cover everything the views actually need.
 */

/**
 * @param {string} selector
 * @param {ParentNode} [scope]
 * @returns {HTMLElement|null}
 */
export const qs = (selector, scope = document) => scope.querySelector(selector);

/**
 * @param {string} selector
 * @param {ParentNode} [scope]
 * @returns {HTMLElement[]}
 */
export const qsa = (selector, scope = document) => [...scope.querySelectorAll(selector)];

/**
 * Create an element with attributes and children in one call.
 *
 * There is deliberately no innerHTML path anywhere in this module. Children
 * are appended as text nodes and attributes are set with setAttribute, so any
 * string that came from a user, a share link, or a third-party API is escaped
 * by the DOM itself and can never become markup. Icons are real SVG elements
 * built by `icon()` below.
 *
 * @param {string} tag
 * @param {Record<string, unknown>} [attrs]
 * @param {(Node|string|null|undefined|false)[]|Node|string} [children]
 * @returns {HTMLElement}
 */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);

  Object.entries(attrs).forEach(([key, value]) => {
    if (value === null || value === undefined || value === false) return;

    if (key === 'class') {
      node.className = String(value);
    } else if (key === 'dataset') {
      Object.entries(value).forEach(([dataKey, dataValue]) => {
        if (dataValue === undefined || dataValue === null) return;
        node.dataset[dataKey] = String(dataValue);
      });
    } else if (key === 'style' && typeof value === 'object') {
      Object.entries(value).forEach(([prop, val]) => {
        if (prop.startsWith('--')) node.style.setProperty(prop, String(val));
        else node.style[prop] = val;
      });
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(value));
    }
  });

  const list = Array.isArray(children) ? children : [children];
  list.forEach((child) => {
    if (child === null || child === undefined || child === false) return;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  });

  return node;
}

/**
 * An SVG icon from the sprite sheet.
 * @param {string} name id within assets/icons/sprite.svg
 * @param {{ className?: string, title?: string }} [options]
 * @returns {SVGElement}
 */
export function icon(name, options = {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', options.className ?? 'icon');
  svg.setAttribute('aria-hidden', options.title ? 'false' : 'true');
  svg.setAttribute('focusable', 'false');
  if (options.title) {
    svg.setAttribute('role', 'img');
    const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
    title.textContent = options.title;
    svg.append(title);
  }
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `assets/icons/sprite.svg#${name}`);
  svg.append(use);
  return svg;
}

/**
 * Replace an element's children in one operation.
 * @param {HTMLElement} parent
 * @param {(Node|string|null|false)[]|Node|string} children
 */
export function render(parent, children) {
  if (!parent) return;
  parent.replaceChildren();
  const list = Array.isArray(children) ? children : [children];
  list.forEach((child) => {
    if (child === null || child === undefined || child === false) return;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  });
}

/**
 * Delegated event listener: one listener on a container handles every current
 * and future descendant matching the selector. This is what keeps a 150-row
 * roster to a single listener instead of 150 of them.
 *
 * @param {HTMLElement|Document} root
 * @param {string} type
 * @param {string} selector
 * @param {(event: Event, target: HTMLElement) => void} handler
 * @returns {() => void} removes the listener
 */
export function delegate(root, type, selector, handler) {
  const listener = (event) => {
    const target = event.target instanceof Element ? event.target.closest(selector) : null;
    if (target && root.contains(target)) handler(event, target);
  };
  root.addEventListener(type, listener);
  return () => root.removeEventListener(type, listener);
}

/**
 * Clone a <template> by id.
 * @param {string} id
 * @returns {DocumentFragment}
 */
export function fromTemplate(id) {
  const template = document.getElementById(id);
  if (!(template instanceof HTMLTemplateElement)) {
    throw new Error(`No <template> found with id "${id}"`);
  }
  return template.content.cloneNode(true);
}

/**
 * Trailing-edge debounce. Used by the venue autocomplete and the dashboard
 * search so typing does not fire a request (or a re-render) per keystroke.
 * @template {(...args: never[]) => void} T
 * @param {T} fn
 * @param {number} [wait]
 * @returns {T & { cancel: () => void }}
 */
export function debounce(fn, wait = 300) {
  let timer;
  const debounced = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  debounced.cancel = () => clearTimeout(timer);
  return debounced;
}

/**
 * Toggle an attribute that reflects a boolean.
 * @param {HTMLElement} node
 * @param {string} name
 * @param {boolean} on
 */
export function setFlag(node, name, on) {
  if (on) node.setAttribute(name, '');
  else node.removeAttribute(name);
}
