import { BaseElement } from "../element.js";


export class List extends BaseElement {
    #head = this.shadowRoot.querySelector("setting-item");
    #title = this.shadowRoot.querySelector("h2");
    #slot = this.shadowRoot.querySelector("slot");
    #dividers = new Set();

    constructor() {
        super();
        this.#setupEventListeners();
        this.#slot.addEventListener("slotchange", () => {
            if (this.isConnected) this.#updateDividers();
        });
    }

    update(attribute) {
        if (!attribute || attribute === "data-title") this.#updateTitle();
        if (!attribute || attribute === "is-collapsible") this.#updateLayout();
        if (this.isConnected && (!attribute || attribute === "data-direction" || attribute === "is-collapsible")) {
            this.#updateDividers();
        }
    }

    #setupEventListeners() {
        this.#head.addEventListener("click", () => {
            this.setActive(!this.getActive());
        });
    }

    #updateTitle() {
        this.#title.textContent = this.getTitle();
    }

    #updateLayout() {
        this.#head.classList.toggle("hidden", !this.getCollapsible());
    }

    #updateDividers() {
        const direction = this.getDirection() === "column" ? "row" : "column";
        const collapsible = this.getCollapsible();
        const children = this.#slot.assignedElements().filter(node => !this.#dividers.has(node));
        const retained = new Set();
        children.forEach((node, index) => {
            if (node.getAttribute("data-direction") !== direction) {
                if (typeof node.setDirection === "function") node.setDirection(direction);
                else if (node.localName.startsWith("setting-")) node.setAttribute("data-direction", direction);
            }
            if ((!collapsible && index === 0) || node.localName === "setting-divider" ||
                children[index - 1]?.localName === "setting-divider") return;
            let divider = node.previousElementSibling;
            if (!this.#dividers.has(divider)) {
                divider = this.ownerDocument.createElement("setting-divider");
                node.before(divider);
            }
            if (divider.getAttribute("data-direction") !== direction) divider.setAttribute("data-direction", direction);
            retained.add(divider);
        });
        for (const divider of this.#dividers) {
            if (!retained.has(divider) && divider.parentElement === this) divider.remove();
        }
        this.#dividers = retained;
    }

    getTemplate() {
        return /*html*/ `
            <setting-item data-direction="row" class="hidden">
                <h2></h2>
                <svg viewBox="0 0 24 24">
                    <use xlink:href="/_upper_/resource/icons/arrow_down_24.svg#arrow_down_24"></use>
                </svg>
            </setting-item>
            <slot></slot>
        `;
    }

    getStyles() {
        return /*css*/ `
            :host([data-direction="column"]) { display: block; padding: 0px 16px; }
            :host([data-direction="row"]) { display: flex; justify-content: space-between; padding: 16px 0px; }
            :host([is-collapsible]) slot { display: none !important; }
            :host([is-active]) slot { display: block !important; }
            :host([is-active]) svg { transform: rotate(-180deg); }
            setting-item { cursor: pointer; font-size: min(var(--font_size_3), 18px); line-height: min(var(--line_height_3), 24px); }
            svg { width: 1rem; height: 1rem; transition: transform .2s ease; }
            h2 { font: inherit; border: 0px; margin: 0px; padding: 0px; }
        `;
    }
}
