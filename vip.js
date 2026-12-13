(function () {
    const FALLBACK_LOCAL_CODES = {
        'ngo-minh-quang': 'quang2026',
        'trai-khong': 'minh2026',
        'nguyen-tan-khang': 'khang2026',
        'do-hung-dung': 'dung2026',
        'nguyen-ngoc-hai': 'hai2026',
        'cu-manh-chung': 'chung2026',
        'nguyen-ngoc-duongg': 'duongg2026',
        'nguyen-minh-luan': 'luan2026',
    };
    const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
    const slugMatch = window.location.pathname.match(/\/([^/]+)\.html$/i);
    const personSlug = slugMatch ? slugMatch[1].toLowerCase() : 'vip';
    const STORAGE_CODE_KEY = `lqc_vip_code_${personSlug}`;
    const STORAGE_LOCAL_PHOTOS_KEY = `lqc_vip_photos_${personSlug}`;

    const lightbox = document.getElementById('vip-lightbox');
    const lightboxImg = document.getElementById('vip-lightbox-img');
    const lightboxClose = document.querySelector('.vip-lightbox-close');
    const galleryGrid = document.querySelector('.vip-gallery-grid');
    const headerBar = document.querySelector('.vip-header-bar');

    const renderedUrls = new Set();
    let unlockedCode = '';
    let pendingDeleteTarget = null;
    let suppressNextClick = false;
    let openCodeBoxForAction = null;
    let resetCodeLock = () => {};

    try {
        sessionStorage.removeItem(STORAGE_CODE_KEY);
    } catch {
        // ignore storage errors
    }

    function normalizeImageKey(url) {
        try {
            return new URL(url, window.location.href).pathname;
        } catch {
            return String(url || '').trim();
        }
    }

    if (galleryGrid) {
        galleryGrid.querySelectorAll('.vip-photo-card img').forEach((img) => {
            const rawSrc = img.getAttribute('src') || img.src;
            if (rawSrc) renderedUrls.add(normalizeImageKey(rawSrc));
        });
    }

    function appendPhotoCard(url, altText) {
        if (!galleryGrid || !url) return;
        const key = normalizeImageKey(url);
        if (renderedUrls.has(key)) return;
        renderedUrls.add(key);

        const card = document.createElement('div');
        card.className = 'vip-photo-card';
        const img = document.createElement('img');
        img.src = url;
        img.alt = altText || 'Ảnh VIP mới';
        card.appendChild(img);
        galleryGrid.appendChild(card);
    }

    function removePhotoCardFromDom(targetUrl, targetIndex) {
        if (!galleryGrid || !targetUrl) return;
        const targetKey = normalizeImageKey(targetUrl);
        const cards = Array.from(galleryGrid.querySelectorAll('.vip-photo-card'));
        let removedCard = null;

        if (typeof targetIndex === 'number' && targetIndex >= 0 && cards[targetIndex]) {
            const img = cards[targetIndex].querySelector('img');
            const src = img ? (img.getAttribute('src') || img.src) : '';
            if (normalizeImageKey(src) === targetKey) {
                removedCard = cards[targetIndex];
            }
        }

        if (!removedCard) {
            removedCard = cards.find((c) => {
                const img = c.querySelector('img');
                const src = img ? (img.getAttribute('src') || img.src) : '';
                return normalizeImageKey(src) === targetKey;
            }) || null;
        }

        if (removedCard) {
            removedCard.remove();
            const stillExists = Array.from(galleryGrid.querySelectorAll('.vip-photo-card img')).some(
                (img) => normalizeImageKey(img.getAttribute('src') || img.src) === targetKey
            );
            if (!stillExists) renderedUrls.delete(targetKey);
        }
    }

    // Lightbox with zoom in / zoom out / reset / pan / pinch
    if (galleryGrid && lightbox && lightboxImg && lightboxClose) {
        let zoomScale = 1;
        let panX = 0;
        let panY = 0;
        let isDragging = false;
        let dragStartX = 0;
        let dragStartY = 0;
        let pinchStartDist = 0;
        let pinchStartScale = 1;

        const zoomBar = document.createElement('div');
        zoomBar.className = 'vip-zoom-controls';
        zoomBar.innerHTML = [
            '<button type="button" class="vip-zoom-btn" data-zoom="out" aria-label="Thu nhỏ">-</button>',
            '<button type="button" class="vip-zoom-reset" data-zoom="reset" title="Đặt lại 100%">100%</button>',
            '<button type="button" class="vip-zoom-btn" data-zoom="in" aria-label="Phóng to">+</button>',
        ].join('');
        lightbox.appendChild(zoomBar);

        const zoomResetBtn = zoomBar.querySelector('.vip-zoom-reset');

        function applyTransform() {
            if (zoomScale <= 1) {
                zoomScale = 1;
                panX = 0;
                panY = 0;
            }
            lightboxImg.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomScale})`;
            lightboxImg.style.cursor = zoomScale > 1 ? 'grab' : 'zoom-in';
            zoomResetBtn.textContent = `${Math.round(zoomScale * 100)}%`;
        }

        function setZoom(nextScale) {
            zoomScale = Math.min(4, Math.max(1, nextScale));
            applyTransform();
        }

        function resetZoom() {
            zoomScale = 1;
            panX = 0;
            panY = 0;
            applyTransform();
        }

        zoomBar.addEventListener('click', (e) => {
            e.stopPropagation();
            const btn = e.target.closest('button');
            if (!btn) return;
            const action = btn.dataset.zoom;
            if (action === 'in') setZoom(zoomScale + 0.4);
            else if (action === 'out') setZoom(zoomScale - 0.4);
            else if (action === 'reset') resetZoom();
        });

        lightboxImg.addEventListener('click', (e) => {
            e.stopPropagation();
        });

        lightboxImg.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            setZoom(zoomScale > 1 ? 1 : 2);
        });

        lightbox.addEventListener('wheel', (e) => {
            if (lightbox.hidden) return;
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.25 : -0.25;
            setZoom(zoomScale + delta);
        }, { passive: false });

        lightboxImg.addEventListener('mousedown', (e) => {
            if (zoomScale <= 1) return;
            isDragging = true;
            dragStartX = e.clientX - panX;
            dragStartY = e.clientY - panY;
            lightboxImg.style.cursor = 'grabbing';
            e.preventDefault();
        });

        window.addEventListener('mousemove', (e) => {
            if (!isDragging) return;
            panX = e.clientX - dragStartX;
            panY = e.clientY - dragStartY;
            applyTransform();
        });

        window.addEventListener('mouseup', () => {
            if (!isDragging) return;
            isDragging = false;
            applyTransform();
        });

        function getTouchDist(t1, t2) {
            const dx = t1.clientX - t2.clientX;
            const dy = t1.clientY - t2.clientY;
            return Math.hypot(dx, dy);
        }

        lightboxImg.addEventListener('touchstart', (e) => {
            if (e.touches.length === 2) {
                pinchStartDist = getTouchDist(e.touches[0], e.touches[1]);
                pinchStartScale = zoomScale;
            } else if (e.touches.length === 1 && zoomScale > 1) {
                isDragging = true;
                dragStartX = e.touches[0].clientX - panX;
                dragStartY = e.touches[0].clientY - panY;
            }
        }, { passive: true });

        lightboxImg.addEventListener('touchmove', (e) => {
            if (e.touches.length === 2 && pinchStartDist > 0) {
                e.preventDefault();
                const dist = getTouchDist(e.touches[0], e.touches[1]);
                setZoom(pinchStartScale * (dist / pinchStartDist));
            } else if (e.touches.length === 1 && isDragging && zoomScale > 1) {
                e.preventDefault();
                panX = e.touches[0].clientX - dragStartX;
                panY = e.touches[0].clientY - dragStartY;
                applyTransform();
            }
        }, { passive: false });

        lightboxImg.addEventListener('touchend', () => {
            isDragging = false;
            pinchStartDist = 0;
        });

        galleryGrid.addEventListener('click', (e) => {
            if (suppressNextClick) {
                suppressNextClick = false;
                e.preventDefault();
                return;
            }
            const img = e.target.closest('.vip-photo-card img');
            if (!img) return;
            lightboxImg.src = img.src;
            lightboxImg.alt = img.alt;
            resetZoom();
            lightbox.hidden = false;
        });

        function closeLightbox() {
            lightbox.hidden = true;
            lightboxImg.src = '';
            resetZoom();
        }

        lightboxClose.addEventListener('click', closeLightbox);
        lightbox.addEventListener('click', (e) => {
            if (e.target === lightbox) closeLightbox();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !lightbox.hidden) closeLightbox();
        });
    }

    // Long-press action menu (Xóa ảnh & Lưu vào thiết bị)
    function setupLongPressMenu() {
        if (!galleryGrid) return;

        const menuOverlay = document.createElement('div');
        menuOverlay.className = 'vip-card-menu-overlay';
        menuOverlay.hidden = true;
        menuOverlay.innerHTML = [
            '<div class="vip-card-menu" role="dialog" aria-label="Tùy chọn ảnh">',
            '  <button type="button" class="vip-menu-item vip-menu-save">',
            '    <i class="fa-solid fa-download"></i> Lưu vào thiết bị',
            '  </button>',
            '  <button type="button" class="vip-menu-item vip-menu-delete">',
            '    <i class="fa-solid fa-trash"></i> Xóa ảnh',
            '  </button>',
            '  <button type="button" class="vip-menu-cancel">Hủy</button>',
            '</div>',
        ].join('');
        document.body.appendChild(menuOverlay);

        const saveBtn = menuOverlay.querySelector('.vip-menu-save');
        const deleteBtn = menuOverlay.querySelector('.vip-menu-delete');
        const cancelBtn = menuOverlay.querySelector('.vip-menu-cancel');

        let activeCard = null;
        let pressTimer = null;
        let startX = 0;
        let startY = 0;

        function openCardMenu(card) {
            activeCard = card;
            // Ẩn nút xóa nếu chưa nhập code
            const deleteBtn = menuOverlay.querySelector('.vip-menu-delete');
            deleteBtn.style.display = unlockedCode ? '' : 'none';
            menuOverlay.hidden = false;
        }

        function closeCardMenu() {
            menuOverlay.hidden = true;
            activeCard = null;
        }

        function cancelPressTimer() {
            if (pressTimer) {
                clearTimeout(pressTimer);
                pressTimer = null;
            }
        }

        galleryGrid.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) return;
            const card = e.target.closest('.vip-photo-card');
            if (!card) return;
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
            cancelPressTimer();
            pressTimer = setTimeout(() => {
                suppressNextClick = true;
                openCardMenu(card);
            }, 450);
        }, { passive: true });

        galleryGrid.addEventListener('touchmove', (e) => {
            if (!pressTimer || e.touches.length !== 1) return;
            if (Math.hypot(e.touches[0].clientX - startX, e.touches[0].clientY - startY) > 10) {
                cancelPressTimer();
            }
        }, { passive: true });

        galleryGrid.addEventListener('touchend', cancelPressTimer);
        galleryGrid.addEventListener('touchcancel', cancelPressTimer);

        galleryGrid.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            const card = e.target.closest('.vip-photo-card');
            if (!card) return;
            startX = e.clientX;
            startY = e.clientY;
            cancelPressTimer();
            pressTimer = setTimeout(() => {
                suppressNextClick = true;
                openCardMenu(card);
            }, 450);
        });

        galleryGrid.addEventListener('mousemove', (e) => {
            if (!pressTimer) return;
            if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
                cancelPressTimer();
            }
        });

        galleryGrid.addEventListener('mouseup', cancelPressTimer);
        galleryGrid.addEventListener('mouseleave', cancelPressTimer);

        galleryGrid.addEventListener('contextmenu', (e) => {
            const card = e.target.closest('.vip-photo-card');
            if (!card) return;
            e.preventDefault();
            openCardMenu(card);
        });

        saveBtn.addEventListener('click', async () => {
            if (!activeCard) return;
            const img = activeCard.querySelector('img');
            if (!img) return;
            const src = img.src;
            const rawName = (img.getAttribute('src') || 'anh-vip.jpg').split('/').pop().split('?')[0] || 'anh-vip.jpg';
            closeCardMenu();

            try {
                const res = await fetch(src);
                const blob = await res.blob();
                const blobUrl = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = blobUrl;
                a.download = rawName;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
            } catch {
                const a = document.createElement('a');
                a.href = src;
                a.download = rawName;
                document.body.appendChild(a);
                a.click();
                a.remove();
            }
        });

        deleteBtn.addEventListener('click', async () => {
            if (!activeCard) return;
            const cardToDelete = activeCard;
            const img = cardToDelete.querySelector('img');
            if (!img) return;
            const rawUrl = img.getAttribute('src') || img.src;
            const cards = Array.from(galleryGrid.querySelectorAll('.vip-photo-card'));
            const cardIndex = cards.indexOf(cardToDelete);
            closeCardMenu();
            await performDeletePhoto(cardToDelete, rawUrl, cardIndex);
        });

        cancelBtn.addEventListener('click', closeCardMenu);
        menuOverlay.addEventListener('click', (e) => {
            if (e.target === menuOverlay) closeCardMenu();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !menuOverlay.hidden) closeCardMenu();
        });
    }

    async function performDeletePhoto(card, rawUrl, cardIndex) {
        if (!window.confirm('Bạn có chắc muốn xóa ảnh này?')) return;

        if (!isHttp) {
            try {
                const list = JSON.parse(localStorage.getItem(STORAGE_LOCAL_PHOTOS_KEY) || '[]');
                const nextList = Array.isArray(list) ? list.filter((item) => item.url !== rawUrl) : [];
                localStorage.setItem(STORAGE_LOCAL_PHOTOS_KEY, JSON.stringify(nextList));
            } catch {
                // ignore storage errors
            }
            removePhotoCardFromDom(rawUrl, cardIndex);
            return;
        }

        try {
            const res = await fetch('/api/vip-photos/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    person: personSlug,
                    code: unlockedCode,
                    url: rawUrl,
                    index: cardIndex,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                alert(data.error || 'Không thể xóa ảnh');
                return;
            }
            removePhotoCardFromDom(rawUrl, cardIndex);

        } catch {
            alert('Không kết nối được server để xóa ảnh');
        }
    }

    function readFileAsDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Không đọc được file'));
            reader.readAsDataURL(file);
        });
    }

    function loadLocalFallbackPhotos() {
        try {
            const list = JSON.parse(localStorage.getItem(STORAGE_LOCAL_PHOTOS_KEY) || '[]');
            if (Array.isArray(list)) {
                list.forEach((item) => appendPhotoCard(item.url, item.alt));
            }
        } catch {
            // ignore storage errors
        }
    }

    async function loadServerPhotos() {
        if (!isHttp) {
            loadLocalFallbackPhotos();
            return;
        }
        try {
            const res = await fetch(`/api/vip-photos?person=${encodeURIComponent(personSlug)}&_=${Date.now()}`, {
                cache: 'no-store',
            });
            if (!res.ok) return;
            const data = await res.json();
            if (Array.isArray(data.photos)) {
                data.photos.forEach((item) => appendPhotoCard(item.url, item.alt));
            }
        } catch {
            // ignore fetch failure
        }
    }

    function startLiveSync() {
        if (!isHttp) return;

        if (typeof EventSource !== 'undefined') {
            const es = new EventSource(`/api/vip-events?person=${encodeURIComponent(personSlug)}`);
            es.addEventListener('photo', (e) => {
                try {
                    const photo = JSON.parse(e.data);
                    if (photo && photo.url) appendPhotoCard(photo.url, photo.alt);
                } catch {
                    // ignore malformed SSE payload
                }
            });
            es.addEventListener('delete', (e) => {
                try {
                    const payload = JSON.parse(e.data);
                    if (payload && payload.url) removePhotoCardFromDom(payload.url, payload.index);
                } catch {
                    // ignore malformed SSE payload
                }
            });
        }

        setInterval(loadServerPhotos, 4000);
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) loadServerPhotos();
        });
        window.addEventListener('focus', loadServerPhotos);
    }

    async function verifyAccessCode(code) {
        const trimmed = (code || '').trim();
        if (!trimmed) return false;
        if (!isHttp) {
            return Boolean(FALLBACK_LOCAL_CODES[personSlug]) && trimmed === FALLBACK_LOCAL_CODES[personSlug];
        }
        const res = await fetch('/api/verify-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ person: personSlug, code: trimmed }),
        });
        if (!res.ok) return false;
        const data = await res.json();
        return Boolean(data.ok);
    }

    function setupCodeUploadControls() {
        if (!headerBar || !galleryGrid) return;
        
        const backBtn = headerBar.querySelector('.vip-back-btn');
        const tagEl = headerBar.querySelector('.section-tag');
        if (!backBtn || !tagEl) return;

        // Re-structure header bar
        headerBar.innerHTML = '';
        
        const topRow = document.createElement('div');
        topRow.className = 'vip-top-row';
        
        const topActions = document.createElement('div');
        topActions.className = 'vip-top-actions';
        
        const subRow = document.createElement('div');
        subRow.className = 'vip-sub-row';

        headerBar.appendChild(topRow);
        headerBar.appendChild(subRow);

        topRow.appendChild(backBtn);
        topRow.appendChild(topActions);
        
        subRow.appendChild(tagEl);

        // Controls
        const codeTrigger = document.createElement('button');
        codeTrigger.type = 'button';
        codeTrigger.className = 'vip-code-trigger';
        codeTrigger.innerHTML = '<i class="fa-solid fa-key"></i> Nhập code';

        const addPhotoBtn = document.createElement('button');
        addPhotoBtn.type = 'button';
        addPhotoBtn.className = 'btn btn-primary vip-add-photo-btn';
        addPhotoBtn.hidden = true;
        addPhotoBtn.innerHTML = '<i class="fa-solid fa-plus"></i> Thêm ảnh';

        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = 'image/jpeg,image/png,image/gif,image/webp,image/*';
        fileInput.multiple = true;
        fileInput.hidden = true;

        const statusText = document.createElement('span');
        statusText.className = 'vip-upload-status';
        statusText.hidden = true;

        const codeBox = document.createElement('form');
        codeBox.className = 'vip-code-box';
        codeBox.hidden = true;
        codeBox.innerHTML = [
            '<div class="vip-code-info"><i class="fa-solid fa-circle-info"></i> Bạn hãy liên hệ theo số điện thoại để nhận mã code</div>',
            '<label class="vip-code-label">Nhập mã code để mở khóa</label>',
            '<input type="password" class="vip-code-input" placeholder="Nhập mã code..." autocomplete="off" required>',
            '<div class="vip-code-actions">',
            '  <button type="submit" class="btn btn-primary vip-code-submit">Mở khóa</button>',
            '  <button type="button" class="vip-code-cancel">Đóng</button>',
            '</div>',
            '<p class="vip-code-error" hidden></p>',
        ].join('');

        topActions.appendChild(codeTrigger);
        topActions.appendChild(addPhotoBtn);
        topActions.appendChild(statusText);
        topActions.appendChild(codeBox);
        topActions.appendChild(fileInput);

        // Bio Editor
        const bioEditor = document.createElement('div');
        bioEditor.className = 'vip-bio-editor';
        bioEditor.hidden = true;
        bioEditor.innerHTML = [
            '<label class="vip-bio-label"><i class="fa-solid fa-pen-to-square"></i> Tiểu sử</label>',
            '<div class="vip-bio-row">',
            '  <input type="text" class="vip-bio-input" placeholder="Viết tiểu sử ngắn gọn..." maxlength="500">',
            '  <button type="button" class="btn btn-primary vip-bio-save">Lưu</button>',
            '</div>',
            '<span class="vip-bio-status" hidden></span>'
        ].join('');
        subRow.appendChild(bioEditor);

        const bioInput = bioEditor.querySelector('.vip-bio-input');
        const bioSaveBtn = bioEditor.querySelector('.vip-bio-save');
        const bioStatus = bioEditor.querySelector('.vip-bio-status');

        const codeLabel = codeBox.querySelector('.vip-code-label');
        const codeInput = codeBox.querySelector('.vip-code-input');
        const codeCancel = codeBox.querySelector('.vip-code-cancel');
        const codeError = codeBox.querySelector('.vip-code-error');

        openCodeBoxForAction = (labelText) => {
            if (codeLabel && labelText) {
                codeLabel.textContent = labelText;
            }
            codeError.hidden = true;
            codeError.textContent = '';
            codeInput.value = '';
            codeBox.hidden = false;
            setTimeout(() => {
                try {
                    codeInput.focus();
                } catch {}
            }, 50);
        };

        async function loadBio() {
            if (!isHttp) return;
            try {
                const res = await fetch(`/api/vip-bios?person=${personSlug}&_=${Date.now()}`);
                if (res.ok) {
                    const data = await res.json();
                    if (data.bio) {
                        bioInput.value = data.bio === '.' ? '' : data.bio;
                    }
                }
            } catch {}
        }

        async function unlockUpload(code) {
            unlockedCode = code;
            codeBox.hidden = true;
            codeTrigger.hidden = true;
            addPhotoBtn.hidden = false;
            bioEditor.hidden = false;
            codeError.hidden = true;

            await loadBio();

            if (pendingDeleteTarget) {
                const target = pendingDeleteTarget;
                pendingDeleteTarget = null;
                await performDeletePhoto(target.card, target.url, target.index);
            }
        }

        resetCodeLock = () => {
            unlockedCode = '';
            pendingDeleteTarget = null;
            codeInput.value = '';
            codeBox.hidden = true;
            codeError.hidden = true;
            codeTrigger.hidden = false;
            addPhotoBtn.hidden = true;
            bioEditor.hidden = true;
            statusText.hidden = true;
            statusText.textContent = '';
        };

        window.addEventListener('pagehide', resetCodeLock);
        window.addEventListener('pageshow', (event) => {
            if (event.persisted) {
                resetCodeLock();
            }
        });

        codeTrigger.addEventListener('click', () => {
            if (!codeBox.hidden) {
                codeBox.hidden = true;
                codeError.hidden = true;
                pendingDeleteTarget = null;
            } else {
                openCodeBoxForAction('Nhập mã code để mở khóa');
            }
        });

        codeCancel.addEventListener('click', () => {
            codeBox.hidden = true;
            codeError.hidden = true;
            pendingDeleteTarget = null;
        });

        codeBox.addEventListener('submit', async (e) => {
            e.preventDefault();
            codeError.hidden = true;
            const entered = codeInput.value.trim();
            try {
                const ok = await verifyAccessCode(entered);
                if (ok) {
                    await unlockUpload(entered);
                } else {
                    codeError.textContent = 'Mã code không đúng!';
                    codeError.hidden = false;
                    codeInput.select();
                }
            } catch {
                codeError.textContent = 'Không kiểm tra được mã code.';
                codeError.hidden = false;
            }
        });

        bioSaveBtn.addEventListener('click', async () => {
            const nextBio = bioInput.value.trim() || '.';
            bioSaveBtn.disabled = true;
            bioStatus.hidden = false;
            bioStatus.textContent = 'Đang lưu...';
            bioStatus.style.color = '#2d6a4f';

            try {
                const res = await fetch('/api/vip-bio', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        person: personSlug,
                        code: unlockedCode,
                        bio: nextBio
                    })
                });
                const data = await res.json();
                if (res.ok) {
                    bioStatus.textContent = 'Đã lưu tiểu sử!';
                    setTimeout(() => { bioStatus.hidden = true; }, 3000);
                } else {
                    bioStatus.textContent = data.error || 'Lỗi khi lưu';
                    bioStatus.style.color = '#c1121f';
                }
            } catch {
                bioStatus.textContent = 'Lỗi kết nối';
                bioStatus.style.color = '#c1121f';
            } finally {
                bioSaveBtn.disabled = false;
            }
        });

        addPhotoBtn.addEventListener('click', () => {
            fileInput.value = '';
            fileInput.click();
        });

        fileInput.addEventListener('change', async () => {
            const files = Array.from(fileInput.files || []);
            if (!files.length) return;

            addPhotoBtn.disabled = true;
            statusText.hidden = false;
            statusText.textContent = `Đang thêm ${files.length} ảnh...`;

            let addedCount = 0;
            for (const file of files) {
                try {
                    const dataUrl = await readFileAsDataUrl(file);
                    if (isHttp) {
                        const res = await fetch('/api/vip-photos', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                person: personSlug,
                                code: unlockedCode,
                                dataUrl,
                                alt: `${personSlug} - Ảnh VIP`,
                            }),
                        });
                        const data = await res.json();
                        if (!res.ok) {
                            throw new Error(data.error || 'Tải ảnh thất bại');
                        }
                        appendPhotoCard(data.photo.url, data.photo.alt);
                        addedCount += 1;
                    } else {
                        const localList = JSON.parse(localStorage.getItem(STORAGE_LOCAL_PHOTOS_KEY) || '[]');
                        const item = { url: dataUrl, alt: `${personSlug} - Ảnh VIP` };
                        localList.push(item);
                        localStorage.setItem(STORAGE_LOCAL_PHOTOS_KEY, JSON.stringify(localList));
                        appendPhotoCard(item.url, item.alt);
                        addedCount += 1;
                    }
                } catch (err) {
                    statusText.textContent = err.message || 'Có lỗi khi thêm ảnh';
                }
            }

            addPhotoBtn.disabled = false;
            if (addedCount > 0) {
                statusText.textContent = isHttp
                    ? `Đã thêm ${addedCount} ảnh!`
                    : `Đã thêm ${addedCount} ảnh (chỉ lưu trên trình duyệt này; hãy mở qua link server để đồng bộ).`;
            }
        });
    }

    loadServerPhotos();
    startLiveSync();
    setupLongPressMenu();
    setupCodeUploadControls();
})();
