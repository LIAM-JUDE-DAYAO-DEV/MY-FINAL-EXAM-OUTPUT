document.addEventListener("DOMContentLoaded", () => {

    // GET CURRENT PAGE
    const file = (location.pathname.split("/").pop() || "index.html").toLowerCase();

    const links = [...document.querySelectorAll(".nav-links a")];

    // NAVIGATION ACTIVE STATE
    links.forEach(link => {

        const u = new URL(link.href, location.href);
        const target = (u.pathname.split("/").pop() || "index.html").toLowerCase();

        if (target === file && !u.hash) {
            link.classList.add("active");
            link.setAttribute("aria-current", "page");
        }

        link.addEventListener("click", () => {

            links.forEach(a => {
                a.classList.remove("active");
                a.removeAttribute("aria-current");
            });

            link.classList.add("active");
            link.setAttribute("aria-current", "location");

        });

    });


    // HOMEPAGE SECTION ACTIVE STATE
    if (file === "index.html") {

        const sectionLinks = links.filter(a => {
            const u = new URL(a.href, location.href);
            const name = (u.pathname.split("/").pop() || "index.html").toLowerCase();
            return name === "index.html" && u.hash;
        });

        const sections = sectionLinks
            .map(a => document.querySelector(a.hash))
            .filter(Boolean);

        if ("IntersectionObserver" in window) {

            const observer = new IntersectionObserver(entries => {

                entries.forEach(entry => {

                    if (entry.isIntersecting) {

                        const active = sectionLinks.find(
                            a => a.hash === "#" + entry.target.id
                        );

                        if (active) {
                            sectionLinks.forEach(a =>
                                a.classList.toggle("active", a === active)
                            );
                        }

                    }

                });

            }, {
                rootMargin: "-25% 0px -60% 0px"
            });

            sections.forEach(section => observer.observe(section));

        }

    }


    // UPDATE SHOPPING CART COUNT
    try {

        const cart = JSON.parse(
            localStorage.getItem("dartzoneCart") || "[]"
        );

        const count = Array.isArray(cart)
            ? cart.reduce(
                (n, item) => n + Math.max(0, Number(item.quantity) || 0),
                0
            )
            : 0;

        document.querySelectorAll(".cart-count").forEach(el => {
            el.textContent = count;
        });

    } catch {

        document.querySelectorAll(".cart-count").forEach(el => {
            el.textContent = "0";
        });

    }

});

// HEADER SEARCH: the box is collapsed until focused, so the first click on the
// magnifier opens it; a click with text typed in runs the search.
document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(".nav-search").forEach(form => {
        const input = form.querySelector("input");
        const button = form.querySelector("button");
        if (!input || !button) return;

        button.addEventListener("click", event => {
            if (!input.value.trim()) {
                event.preventDefault();
                input.focus();
            }
        });

        form.addEventListener("submit", event => {
            if (!input.value.trim()) {
                event.preventDefault();
                input.focus();
            }
        });
    });
});