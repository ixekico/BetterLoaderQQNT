export async function onSettingWindowCreated(view) {
    const config = await LiteLoader.api.config.get('hello_betterloader', { count: 0 });
    const button = document.createElement('button'); button.textContent = `点击次数：${config.count}`;
    button.addEventListener('click', async () => {
        button.disabled = true;
        try { await LiteLoader.api.config.set('hello_betterloader', { count: config.count + 1 }); config.count++; button.textContent = `点击次数：${config.count}`; }
        catch (error) { button.textContent = error.message; }
        finally { button.disabled = false; }
    });
    view.append(button);
}
