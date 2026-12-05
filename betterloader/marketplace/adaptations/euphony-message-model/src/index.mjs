// Euphony's renderer-side message model. All input is supplied by the caller.
export class SingleMessage {
    static fromNative(element) {
        if (element?.elementType === 1 && typeof element.textElement?.content === 'string' && !element.textElement.atType) {
            return new PlainText(element.textElement.content);
        }
        return new Raw(element);
    }
}
export class PlainText extends SingleMessage {
    #content;
    constructor(content) {
        super();
        if (typeof content !== 'string') throw new TypeError('需要文本消息');
        this.#content = content;
    }
    static getElementType() { return 1; }
    getContent() { return this.#content; }
    async toElement() { return { elementId: '', elementType: 1, textElement: { content: this.#content } }; }
}
export class Raw extends SingleMessage {
    #element;
    constructor(element) { super(); this.#element = structuredClone(element); }
    getElement() { return structuredClone(this.#element); }
    async toElement() { return this.getElement(); }
}
export class MessageChain {
    #elements = [];
    static fromNative(elements) {
        const chain = new MessageChain();
        for (const element of elements) chain.append(SingleMessage.fromNative(element));
        return chain;
    }
    append(element) { this.#elements.push(element); return this; }
    pop() { this.#elements.pop(); return this; }
    remove(index) { this.#elements.splice(index, 1); return this; }
    get(index) { return this.#elements[index]; }
    contentToString() {
        return this.#elements.map(message => {
            if (message instanceof PlainText) return message.getContent();
            const raw = message.getElement();
            if (raw?.elementType === 1) return raw.textElement?.content ?? '';
            if (raw?.elementType === 2) return '[图片]';
            if (raw?.elementType === 4) return '[语音]';
            return '';
        }).join('');
    }
    async toElements() { return Promise.all(this.#elements.map(message => message.toElement())); }
}
