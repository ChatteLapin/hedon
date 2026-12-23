/** Inside the library: remembers some inline properties, and gives back only those, whatever else has changed since. */
export function keepStyle(el: HTMLElement, names: string[]): () => void {
  const was = names.map((name) => [name, el.style.getPropertyValue(name), el.style.getPropertyPriority(name)] as const);
  return () => {
    for (const [name, value, priority] of was) el.style.setProperty(name, value, priority);
    if (!el.getAttribute('style')) el.removeAttribute('style');
  };
}
