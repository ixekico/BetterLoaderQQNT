const slugs = ['telegram_chat', 'anti_recall'];

function featuredRank(slug) {
    const index = slugs.indexOf(slug);
    return index < 0 ? 0 : slugs.length - index;
}

function orderFeatured(plugins) {
    return plugins.toSorted((a, b) => featuredRank(b.slug) - featuredRank(a.slug));
}

module.exports = { featuredRank, orderFeatured };
