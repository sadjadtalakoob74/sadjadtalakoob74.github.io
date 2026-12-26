// Scatter a few twinkling stars in the hero sky (decorative only).
(function () {
  var sky = document.querySelector('.stars');
  if (sky) {
    var kinds = ['', '', 'gold', 'lav'];
    for (var i = 0; i < 46; i++) {
      var s = document.createElement('span');
      var size = 2 + Math.random() * 3.5;
      s.className = 'star ' + kinds[Math.floor(Math.random() * kinds.length)];
      s.style.cssText =
        'left:' + (Math.random() * 100).toFixed(2) + '%;' +
        'top:' + (Math.random() * 92).toFixed(2) + '%;' +
        'width:' + size.toFixed(1) + 'px;height:' + size.toFixed(1) + 'px;' +
        '--d:' + (3 + Math.random() * 4).toFixed(1) + 's;' +
        '--delay:' + (Math.random() * 4).toFixed(1) + 's;';
      sky.appendChild(s);
    }
  }
  // Screenshot viewer on app pages.
  var box = document.getElementById('lightbox');
  if (box && box.showModal) {
    var big = document.getElementById('lightbox-img');
    document.addEventListener('click', function (e) {
      var shot = e.target.closest && e.target.closest('.shot');
      if (shot) {
        big.src = shot.getAttribute('data-full');
        big.alt = shot.getAttribute('data-alt') || '';
        box.showModal();
      } else if (e.target === box || e.target === big) {
        box.close();
      }
    });
  }
  var year = document.getElementById('year');
  if (year) year.textContent = new Date().getFullYear();
})();
