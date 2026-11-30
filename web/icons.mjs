const paths = {
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  github: '<path d="M9 20c-4.3 1.3-4.3-2.2-6-2.8M15 22v-3.4c.1-.9-.3-1.7-.9-2.3 3-.4 6.1-1.5 6.1-6.7 0-1.3-.5-2.6-1.3-3.5.3-.9.3-2.1-.2-3 0 0-1.1-.3-3.6 1.3a12.5 12.5 0 0 0-6.2 0C6.4 2.8 5.3 3.1 5.3 3.1c-.5.9-.5 2.1-.2 3-.8.9-1.3 2.2-1.3 3.5 0 5.2 3.1 6.3 6.1 6.7-.6.6-1 1.4-.9 2.3V22"/>',
  import: '<path d="M12 3v13m-4-4 4 4 4-4M5 15v5h14v-5"/>',
  download: '<path d="M12 3v10m-4-4 4 4 4-4M4 15v5h16v-5"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 3v3m6-3v3M9 18v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3"/><rect x="10" y="10" width="4" height="4"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  split: '<path d="M3 7h16m-4-4 4 4-4 4M21 17H5m4 4-4-4 4-4"/>',
  focus: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M12 9v6m-3-3h6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  link: '<path d="m10 13 4-4m-6 6-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m2 8a3 3 0 0 0 4 0l4-4a3 3 0 0 0-4-4l-1 1"/>',
  logs: '<path d="M4 6h16M4 12h16M4 18h16M8 4v16"/>',
  document: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
};

export function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name] ?? ''}</svg>`;
}

for (const target of document.querySelectorAll('[data-icon]')) target.innerHTML = icon(target.dataset.icon);
