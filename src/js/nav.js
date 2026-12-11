/**
 * Mobile menu: the burger button shows and hides the main navigation.
 * Without JavaScript the navigation is simply always visible.
 */
export class Nav {
  constructor(button, nav) {
    this.button = button;
    this.nav = nav;
  }

  init() {
    if (!this.button || !this.nav) return;

    this.collapse();
    this.button.addEventListener('click', () => this.toggle());
    document.addEventListener('keydown', (event) => {
      const isOpen = !this.nav.classList.contains('nav--collapsed');
      if (event.key === 'Escape' && isOpen && this.button.offsetParent !== null) {
        this.collapse();
        this.button.focus();
      }
    });
  }

  collapse() {
    this.nav.classList.add('nav--collapsed');
    this.button.setAttribute('aria-expanded', 'false');
  }

  toggle() {
    const isCollapsed = this.nav.classList.toggle('nav--collapsed');
    this.button.setAttribute('aria-expanded', String(!isCollapsed));
  }
}
