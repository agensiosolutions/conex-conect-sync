/*
 * Panoul de admin: simulatorul de preț și trimiterea deciziilor.
 *
 * Simulatorul calculează în browser pentru că trebuie să răspundă instantaneu când omul trage de un adaos. Costurile
 * celor câteva mii de produse sunt deja în pagină, iar formula e scurtă. Oglinda ei din PHP e `ccs_pret()`; dacă una
 * se schimbă, trebuie schimbată și cealaltă, iar la salvare serverul recalculează și pagina arată cifrele lui.
 */
( function () {
	'use strict';

	var date = window.ccsDate || {};
	var sim = date.simulator || {};
	var texte = date.texte || {};

	function lei( v, zecimale ) {
		return new Intl.NumberFormat( 'ro-RO', {
			minimumFractionDigits: zecimale === undefined ? 2 : zecimale,
			maximumFractionDigits: zecimale === undefined ? 2 : zecimale
		} ).format( v );
	}

	function nr( v ) {
		return new Intl.NumberFormat( 'ro-RO' ).format( v );
	}

	function arataStare( element, text, eroare ) {
		if ( ! element ) {
			return;
		}
		element.textContent = text;
		element.classList.toggle( 'ccs-eroare', !! eroare );
	}

	/** Trimite ceva la server, cu nonce-ul paginii. */
	function trimite( actiune, campuri ) {
		var corp = new URLSearchParams();
		corp.append( 'action', actiune );
		corp.append( '_wpnonce', date.nonce );
		Object.keys( campuri ).forEach( function ( k ) {
			corp.append( k, campuri[ k ] );
		} );

		return fetch( date.ajaxurl || window.ajaxurl, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
			body: corp.toString()
		} ).then( function ( r ) {
			return r.json();
		} );
	}

	/** Lasă apăsată varianta aleasă, ca rândul să-și spună singur starea. */
	function marcheazaAleasa( gazda, buton ) {
		gazda.querySelectorAll( '.ccs-alegere' ).forEach( function ( b ) {
			b.setAttribute( 'aria-pressed', b === buton ? 'true' : 'false' );
		} );
	}

	/** Rândul sau cardul care ține o decizie. */
	function gazdaRand( el ) {
		return el.closest( 'tr' ) || el.closest( '.ccs-potrivire' ) || el;
	}

	/**
	 * Scade cifra din dreptul tabului curent, fără să reîncarce pagina.
	 *
	 * Taburile sunt pagini separate, deci contorul care trebuie ținut la zi e cel din navigație, nu cifrele mari de
	 * pe panou.
	 */
	function actualizeazaRest() {
		var ramase = document.querySelectorAll( '.ccs-principal [data-tip]:not(.ccs-rezolvat) .ccs-decizie' );
		var vazute = {};
		var total = 0;
		ramase.forEach( function ( b ) {
			var gazda = b.closest( '[data-tip]' );
			if ( 'epuizare' === gazda.getAttribute( 'data-tip' ) ) {
				return;
			}
			if ( gazdaRand( gazda ).classList.contains( 'ccs-rezolvat' ) ) {
				return;
			}
			var cheie = gazda.getAttribute( 'data-tip' ) + ':' + gazda.getAttribute( 'data-referinta' );
			if ( vazute[ cheie ] ) {
				return;
			}
			vazute[ cheie ] = true;
			total++;
		} );

		var activ = document.querySelector( '.ccs-nav__link[aria-current="page"] .ccs-nav__rest' );
		if ( activ ) {
			if ( total > 0 ) {
				activ.textContent = nr( total );
			} else {
				activ.remove();
			}
		}

		actualizeazaProgres( total );
	}

	/** Mută bara de progres după câte răspunsuri mai lipsesc. */
	function actualizeazaProgres( raman ) {
		var bara = document.querySelector( '.ccs-progres' );
		if ( ! bara ) {
			return;
		}
		var total = document.querySelectorAll( '.ccs-principal [data-tip]:not([data-tip="epuizare"])' ).length;
		if ( ! total ) {
			return;
		}
		var gata = total - raman;
		var umplut = bara.querySelector( '.ccs-progres__umplut' );
		umplut.style.width = Math.round( 100 * gata / total ) + '%';
		umplut.classList.toggle( 'ccs-progres__umplut--gata', gata >= total );
		bara.querySelector( 'span:last-child' ).textContent = nr( gata ) + ' din ' + nr( total ) + ' rezolvate';
	}

	/* Butoanele de decizie, prinse o dată pe toată pagina. */
	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-decizie' );
		if ( ! buton ) {
			return;
		}
		ev.preventDefault();

		var gazda = buton.closest( '[data-tip]' );
		if ( ! gazda ) {
			return;
		}
		var rand = gazdaRand( gazda );
		var stare = rand.querySelector( '.ccs-stare-text' ) || gazda.querySelector( '.ccs-stare-text' );
		var butoane = gazda.querySelectorAll( '.ccs-decizie' );

		butoane.forEach( function ( b ) {
			b.disabled = true;
		} );
		arataStare( stare, texte.lucrez, false );

		trimite( 'ccs_decizie', {
			tip: gazda.getAttribute( 'data-tip' ),
			referinta: gazda.getAttribute( 'data-referinta' ) || '',
			valoare: buton.getAttribute( 'data-valoare' )
		} ).then( function ( raspuns ) {
			butoane.forEach( function ( b ) {
				b.disabled = false;
			} );
			if ( ! raspuns || ! raspuns.success ) {
				arataStare( stare, ( raspuns && raspuns.data && raspuns.data.mesaj ) || texte.eroare, true );
				return;
			}
			arataStare( stare, raspuns.data.efect || texte.salvat, false );
			marcheazaAleasa( gazda, buton );
			rand.classList.add( 'ccs-rezolvat' );
			actualizeazaRest();
		} ).catch( function () {
			butoane.forEach( function ( b ) {
				b.disabled = false;
			} );
			arataStare( stare, texte.eroare, true );
		} );
	} );

	/* „La fel pentru toate”. Primul clic cere confirmare pe buton, al doilea trimite. */
	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-lot' );
		if ( ! buton ) {
			return;
		}
		ev.preventDefault();

		var bara = buton.closest( '[data-tip-lot]' );
		var tip = bara.getAttribute( 'data-tip-lot' );
		var stare = bara.querySelector( '.ccs-stare-text' );
		var zona = bara.closest( '.ccs-card' ) || document;
		var ramase = [];

		zona.querySelectorAll( '[data-tip="' + tip + '"]' ).forEach( function ( el ) {
			if ( ! gazdaRand( el ).classList.contains( 'ccs-rezolvat' ) ) {
				ramase.push( el );
			}
		} );

		if ( ! ramase.length ) {
			arataStare( stare, texte.nimic, false );
			return;
		}

		if ( 'da' !== buton.getAttribute( 'data-confirma' ) ) {
			// Primul clic: cerem confirmarea pe buton, și o anulăm pe celelalte.
			bara.querySelectorAll( '.ccs-lot' ).forEach( function ( b ) {
				b.removeAttribute( 'data-confirma' );
				b.textContent = b.getAttribute( 'data-eticheta' );
			} );
			buton.setAttribute( 'data-confirma', 'da' );
			buton.textContent = texte.confirma + ' (' + nr( ramase.length ) + ')';
			return;
		}

		buton.disabled = true;
		buton.textContent = buton.getAttribute( 'data-eticheta' );
		buton.removeAttribute( 'data-confirma' );
		arataStare( stare, texte.lucrez, false );

		trimite( 'ccs_decizie_lot', {
			tip: tip,
			valoare: buton.getAttribute( 'data-valoare' ),
			referinte: ramase.map( function ( el ) {
				return el.getAttribute( 'data-referinta' );
			} ).join( ',' )
		} ).then( function ( raspuns ) {
			buton.disabled = false;
			if ( ! raspuns || ! raspuns.success ) {
				arataStare( stare, ( raspuns && raspuns.data && raspuns.data.mesaj ) || texte.eroare, true );
				return;
			}
			var valoare = buton.getAttribute( 'data-valoare' );
			ramase.forEach( function ( el ) {
				var rand = gazdaRand( el );
				marcheazaAleasa( el, el.querySelector( '.ccs-alegere[data-valoare="' + valoare + '"]' ) );
				rand.classList.add( 'ccs-rezolvat' );
				arataStare( rand.querySelector( '.ccs-stare-text' ), texte.salvat, false );
			} );
			arataStare( stare, raspuns.data.efect, false );
			actualizeazaRest();
		} ).catch( function () {
			buton.disabled = false;
			arataStare( stare, texte.eroare, true );
		} );
	} );

	/* Comutatorul de rulare automată. Pagina se reîncarcă după, ca ora următoarei rulări să fie cea reală, nu una
	   ghicită în browser. */
	var joburi = document.getElementById( 'ccs-joburi' );
	if ( joburi ) {
		joburi.addEventListener( 'click', function ( ev ) {
			ev.preventDefault();
			var stare = document.getElementById( 'ccs-joburi-stare' );
			joburi.disabled = true;
			arataStare( stare, texte.lucrez, false );

			trimite( 'ccs_joburi', { pornit: 'true' === joburi.dataset.pornit ? 'false' : 'true' } )
				.then( function ( raspuns ) {
					if ( ! raspuns || ! raspuns.success ) {
						joburi.disabled = false;
						arataStare( stare, ( raspuns && raspuns.data && raspuns.data.mesaj ) || texte.eroare, true );
						return;
					}
					arataStare( stare, raspuns.data.efect, false );
					window.location.reload();
				} )
				.catch( function () {
					joburi.disabled = false;
					arataStare( stare, texte.eroare, true );
				} );
		} );
	}

	/* Retragerea unui grup de la vanzare. Doi pasi, ca la „la fel pentru toate”: operatia atinge mii de produse. */
	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-retrage' );
		if ( ! buton ) {
			return;
		}
		ev.preventDefault();

		var grup = buton.closest( '[data-grup]' );
		var stare = grup.querySelector( '.ccs-stare-text' );

		if ( 'da' !== buton.getAttribute( 'data-confirma' ) ) {
			buton.setAttribute( 'data-confirma', 'da' );
			buton.textContent = texte.confirma;
			return;
		}

		buton.disabled = true;
		buton.textContent = buton.getAttribute( 'data-eticheta' );
		buton.removeAttribute( 'data-confirma' );
		arataStare( stare, texte.lucrez, false );

		trimite( 'ccs_retrage', { grup: buton.getAttribute( 'data-grup' ) } )
			.then( function ( raspuns ) {
				if ( ! raspuns || ! raspuns.success ) {
					buton.disabled = false;
					arataStare( stare, ( raspuns && raspuns.data && raspuns.data.mesaj ) || texte.eroare, true );
					return;
				}
				arataStare( stare, raspuns.data.efect, false );
				buton.remove();
			} )
			.catch( function () {
				buton.disabled = false;
				arataStare( stare, texte.eroare, true );
			} );
	} );

	/* Alegerea categoriei din magazin pentru o categorie a furnizorului. Se salveaza la schimbarea selectorului, fara buton: e o
	   alegere dintr-o lista, nu o operatie in masa. */
	document.addEventListener( 'change', function ( ev ) {
		var select = ev.target.closest( '.ccs-de-mapat__select' );
		if ( ! select ) {
			return;
		}
		var rand = select.closest( '[data-cale]' );
		var stare = rand.querySelector( '.ccs-stare-text' );

		select.disabled = true;
		arataStare( stare, texte.lucrez, false );

		trimite( 'ccs_mapeaza', { cale: rand.getAttribute( 'data-cale' ), term_id: select.value } )
			.then( function ( raspuns ) {
				select.disabled = false;
				if ( ! raspuns || ! raspuns.success ) {
					arataStare( stare, ( raspuns && raspuns.data && raspuns.data.mesaj ) || texte.eroare, true );
					return;
				}
				arataStare( stare, raspuns.data.efect, false );
				rand.classList.toggle( 'ccs-de-mapat__rand--gata', '0' !== select.value );
			} )
			.catch( function () {
				select.disabled = false;
				arataStare( stare, texte.eroare, true );
			} );
	} );

	/* Revenirea dintr-o rulare. Doua clicuri, ca la „la fel pentru toate”: o operatie care atinge mii de produse
	   nu se da dintr-un clic ratat. Nu folosim confirm() din browser, fiindca blocheaza extensia. */
	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-revino' );
		if ( ! buton ) {
			return;
		}
		ev.preventDefault();

		var stare = buton.parentNode.querySelector( '.ccs-stare-text' );

		if ( 'da' !== buton.getAttribute( 'data-confirma' ) ) {
			if ( ! buton.getAttribute( 'data-eticheta' ) ) {
				buton.setAttribute( 'data-eticheta', buton.textContent );
			}
			buton.setAttribute( 'data-confirma', 'da' );
			buton.textContent = texte.confirmaRevenirea;
			return;
		}

		buton.disabled = true;
		buton.textContent = buton.getAttribute( 'data-eticheta' );
		buton.removeAttribute( 'data-confirma' );
		arataStare( stare, texte.lucrez, false );

		trimite( 'ccs_revino', { rulare: buton.getAttribute( 'data-rulare' ) } )
			.then( function ( raspuns ) {
				if ( ! raspuns || ! raspuns.success ) {
					buton.disabled = false;
					arataStare( stare, ( raspuns && raspuns.data && raspuns.data.mesaj ) || texte.eroare, true );
					return;
				}
				arataStare( stare, raspuns.data.efect, false );
				// Butonul dispare: aceeasi rulare nu se mai poate da inapoi a doua oara.
				buton.remove();
			} )
			.catch( function () {
				buton.disabled = false;
				arataStare( stare, texte.eroare, true );
			} );
	} );

	/* Selectia din catalogul furnizorului. Cand ai bifat ceva, bara de filtre e inlocuita de bara de selectie:
	   tiparul Polaris, si singurul moment in care actiunile in masa au rost. */
	function bifateleCatalog() {
		return Array.prototype.slice.call( document.querySelectorAll( '.ccs-bifa-produs:checked' ) );
	}

	function aratSelectia() {
		var filtre = document.querySelector( '[data-zona-filtre]' );
		var selectie = document.querySelector( '[data-zona-selectie]' );
		if ( ! filtre || ! selectie ) {
			return;
		}
		var bifate = bifateleCatalog();
		filtre.hidden = bifate.length > 0;
		selectie.hidden = bifate.length === 0;
		var cate = selectie.querySelector( '.ccs-selectie__cate' );
		if ( cate ) {
			cate.textContent = texte.selectate.replace( '%d', nr( bifate.length ) );
		}
	}

	document.addEventListener( 'change', function ( ev ) {
		if ( ev.target.classList.contains( 'ccs-bifa-produs' ) ) {
			aratSelectia();
		}
	} );

	document.addEventListener( 'click', function ( ev ) {
		if ( ! ev.target.closest( '.ccs-sterge-selectia' ) ) {
			return;
		}
		ev.preventDefault();
		bifateleCatalog().forEach( function ( b ) {
			b.checked = false;
		} );
		aratSelectia();
	} );

	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-importa-selectate' );
		if ( ! buton ) {
			return;
		}
		ev.preventDefault();

		var bifate = bifateleCatalog();
		if ( ! bifate.length ) {
			return;
		}
		var stare = buton.parentNode.querySelector( '.ccs-stare-text' );

		buton.disabled = true;
		arataStare( stare, texte.lucrez, false );

		trimite( 'ccs_importa', {
			coduri: bifate.map( function ( b ) {
				return b.value;
			} ).join( ',' )
		} )
			.then( function ( raspuns ) {
				buton.disabled = false;
				if ( ! raspuns || ! raspuns.success ) {
					arataStare( stare, ( raspuns && raspuns.data && raspuns.data.mesaj ) || texte.eroare, true );
					return;
				}
				arataStare( stare, raspuns.data.efect, false );
				// Produsele aduse nu mai pot fi aduse a doua oara: le scoatem din grila.
				bifate.forEach( function ( b ) {
					var card = b.closest( '.ccs-produs-card' );
					if ( card ) {
						card.remove();
					}
				} );
				aratSelectia();
			} )
			.catch( function () {
				buton.disabled = false;
				arataStare( stare, texte.eroare, true );
			} );
	} );

	/* Pornirea scrierii pe site. Doua apasari, ca la revenire: dupa asta sincronizarea chiar schimba produse. */
	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-porneste-scrierea' );
		if ( ! buton ) {
			return;
		}
		ev.preventDefault();

		var stare = buton.parentNode.querySelector( '.ccs-stare-text' );

		if ( 'da' !== buton.getAttribute( 'data-confirma' ) ) {
			buton.setAttribute( 'data-confirma', 'da' );
			buton.textContent = texte.confirmaScrierea;
			return;
		}

		buton.disabled = true;
		buton.textContent = buton.getAttribute( 'data-eticheta' );
		buton.removeAttribute( 'data-confirma' );
		arataStare( stare, texte.lucrez, false );

		trimite( 'ccs_scriere', { pornit: '1' } )
			.then( function ( raspuns ) {
				if ( ! raspuns || ! raspuns.success ) {
					buton.disabled = false;
					arataStare( stare, ( raspuns && raspuns.data && raspuns.data.mesaj ) || texte.eroare, true );
					return;
				}
				arataStare( stare, raspuns.data.efect, false );
				buton.remove();
			} )
			.catch( function () {
				buton.disabled = false;
				arataStare( stare, texte.eroare, true );
			} );
	} );

	/* ---------------------------------------------------------------- catalogul furnizorului */

	/* Filtrele raman in URL, ca butonul Inapoi sa functioneze si o cautare sa se poata trimite cuiva, dar
	   lista se schimba pe loc. Paginarea prin reincarcare arunca omul in capul paginii si il pune sa deruleze
	   iar pana la produse, la fiecare pagina. Pe o lista din care alegi produs cu produs, asta e inacceptabil. */
	function filtreleCatalogului() {
		var f = document.querySelector( '.ccs-filtre__form' );
		if ( ! f ) {
			return null;
		}
		return {
			cautare: ( f.querySelector( '[name=ccs_caut]' ) || {} ).value || '',
			brand: ( f.querySelector( '[name=ccs_brand]' ) || {} ).value || '',
			cale: ( f.querySelector( '[name=ccs_cale]' ) || {} ).value || '',
			toate: ( f.querySelector( '[name=ccs_toate]' ) || {} ).checked ? 1 : 0
		};
	}

	function incarcaLista( pagina, pastreazaLocul ) {
		var zona = document.querySelector( '[data-lista-produse]' );
		var f = filtreleCatalogului();
		if ( ! zona || ! f ) {
			return;
		}

		var sus = zona.getBoundingClientRect().top + window.scrollY;
		zona.classList.add( 'e-incarca' );

		trimite( 'ccs_catalog_lista', {
			cautare: f.cautare, brand: f.brand, cale: f.cale, toate: f.toate, pagina: pagina || 1
		} ).then( function ( r ) {
			zona.classList.remove( 'e-incarca' );
			if ( ! r || ! r.success || ! r.data ) {
				return;
			}
			zona.innerHTML = r.data.html;

			/* URL-ul tine pasul, ca Inapoi sa duca unde trebuie. */
			var u = new URL( window.location.href );
			u.searchParams.set( 'ccs_pag', r.data.pagina );
			if ( f.cautare ) { u.searchParams.set( 'ccs_caut', f.cautare ); } else { u.searchParams.delete( 'ccs_caut' ); }
			if ( f.brand ) { u.searchParams.set( 'ccs_brand', f.brand ); } else { u.searchParams.delete( 'ccs_brand' ); }
			if ( f.cale ) { u.searchParams.set( 'ccs_cale', f.cale ); } else { u.searchParams.delete( 'ccs_cale' ); }
			window.history.replaceState( {}, '', u );

			/* Lista ramane unde era pe ecran: la pagina urmatoare vrei acelasi loc, nu capul paginii. */
			if ( ! pastreazaLocul ) {
				window.scrollTo( { top: sus - 80, behavior: 'smooth' } );
			}
		} ).catch( function () {
			zona.classList.remove( 'e-incarca' );
		} );
	}

	/* Paginarea. */
	document.addEventListener( 'click', function ( ev ) {
		var leg = ev.target.closest( '[data-lista-produse] .ccs-paginare a' );
		if ( ! leg ) {
			return;
		}
		ev.preventDefault();
		var u = new URL( leg.href, window.location.origin );
		incarcaLista( parseInt( u.searchParams.get( 'ccs_pag' ) || '1', 10 ), false );
	} );

	/* Filtrele: trimiterea formularului nu mai reincarca pagina. */
	document.addEventListener( 'submit', function ( ev ) {
		if ( ! ev.target.classList || ! ev.target.classList.contains( 'ccs-filtre__form' ) ) {
			return;
		}
		if ( ! document.querySelector( '[data-lista-produse]' ) ) {
			return;
		}
		ev.preventDefault();
		incarcaLista( 1, true );
	} );

	document.addEventListener( 'change', function ( ev ) {
		var c = ev.target.closest( '.ccs-filtre__form select, .ccs-filtre__form input[type=checkbox]' );
		if ( ! c || ! document.querySelector( '[data-lista-produse]' ) ) {
			return;
		}
		incarcaLista( 1, true );
	} );

	/* „Vezi produsele”: deschide produsele categoriei chiar sub randul ei.
	   Pana acum trimitea omul intr-o lista de jos, unde trebuia sa regaseasca singur calea intr-un select cu
	   nouazeci si sapte de intrari. Cine se uita la „Placute frana” vrea sa vada placutele acolo. */
	function numaraAlese( panou ) {
		return panou.querySelectorAll( '.ccs-prand.e-ales' ).length;
	}

	function impropspateazaBara( panou ) {
		var b = panou.querySelector( '[data-bara-import]' );
		if ( ! b ) {
			return;
		}
		var n = numaraAlese( panou );
		var buton = b.querySelector( '.ccs-panou__importa' );
		b.querySelector( '[data-cate]' ).textContent = n;
		if ( buton ) {
			buton.disabled = ! n;
		}
	}

	function incarcaPanou( panou, pagina ) {
		panou.classList.add( 'e-incarca' );
		return trimite( 'ccs_catalog_lista', {
			cale: panou.dataset.cale, pagina: pagina || 1, stil: 'randuri', toate: 0
		} ).then( function ( r ) {
			panou.classList.remove( 'e-incarca' );
			if ( ! r || ! r.success ) {
				return;
			}
			panou.querySelector( '[data-continut]' ).innerHTML = r.data.html;
			var t = panou.querySelector( '[data-total]' );
			if ( t ) {
				t.textContent = r.data.total;
			}
			impropspateazaBara( panou );
		} ).catch( function () {
			panou.classList.remove( 'e-incarca' );
		} );
	}

	document.addEventListener( 'click', function ( ev ) {
		var b = ev.target.closest( '.ccs-vezi-produsele' );
		if ( ! b ) {
			return;
		}
		var rand = b.closest( '[data-cale]' ).parentElement;
		var panou = rand.querySelector( '[data-panou-produse]' ) || b.closest( '.ccs-de-mapat__rand' ).nextElementSibling;
		if ( ! panou ) {
			return;
		}

		if ( ! panou.hidden ) {
			panou.hidden = true;
			b.setAttribute( 'aria-expanded', 'false' );
			b.textContent = b.dataset.inchis;
			return;
		}

		panou.hidden = false;
		b.setAttribute( 'aria-expanded', 'true' );
		b.textContent = b.dataset.deschis;

		if ( panou.dataset.incarcat ) {
			return;
		}
		panou.dataset.cale = b.dataset.cale;
		panou.dataset.incarcat = '1';
		panou.innerHTML =
			'<div class="ccs-panou__bara" data-bara-import>' +
				'<span class="ccs-panou__cate"><strong data-cate>0</strong> alese din <span data-total>…</span></span>' +
				'<button type="button" class="ccs-btn ccs-btn--principal ccs-btn--mic ccs-panou__importa" disabled>' +
					( b.dataset.importa || 'Adu-le pe site' ) +
				'</button>' +
				'<span class="ccs-stare-text ccs-panou__stare"></span>' +
			'</div>' +
			'<div data-continut></div>';
		incarcaPanou( panou, 1 );
	} );

	/* Paginarea dinauntrul panoului. */
	document.addEventListener( 'click', function ( ev ) {
		var leg = ev.target.closest( '[data-panou-produse] .ccs-paginare a' );
		if ( ! leg ) {
			return;
		}
		ev.preventDefault();
		var u = new URL( leg.href, window.location.origin );
		incarcaPanou( leg.closest( '[data-panou-produse]' ), parseInt( u.searchParams.get( 'ccs_pag' ) || '1', 10 ) );
	} );

	/* Importul celor alese din panou. */
	document.addEventListener( 'click', function ( ev ) {
		var b = ev.target.closest( '.ccs-panou__importa' );
		if ( ! b ) {
			return;
		}
		var panou = b.closest( '[data-panou-produse]' );
		var stare = panou.querySelector( '.ccs-panou__stare' );
		var coduri = [];
		panou.querySelectorAll( '.ccs-prand.e-ales' ).forEach( function ( r ) {
			coduri.push( r.dataset.cod );
		} );
		if ( ! coduri.length ) {
			return;
		}

		b.disabled = true;
		stare.className = 'ccs-stare-text';

		/* Pe loturi de 30, nu dintr-o data. Fiecare produs adus descarca si pozele lui, iar o categorie are
		   patru sute cincizeci: o singura cerere ar depasi orice limita de timp a serverului, si de-aia
		   endpointul are oricum un plafon. Loturile dau si ceva ce o cerere lunga n-ar da: omul vede cat s-a
		   facut pana acum, deci stie ca merge. */
		var LOT = 30;
		var facute = 0;
		var create = 0;
		var oprit = false;

		function lotulUrmator() {
			if ( oprit || facute >= coduri.length ) {
				b.disabled = false;
				if ( ! oprit ) {
					stare.className = 'ccs-stare-text';
					stare.textContent = create + ' produse aduse pe site.';
					incarcaPanou( panou, 1 );
				}
				return;
			}

			var lot = coduri.slice( facute, facute + LOT );
			stare.textContent = 'Aduc produsele... ' + facute + ' din ' + coduri.length;

			trimite( 'ccs_importa', { coduri: lot.join( ',' ) } ).then( function ( r ) {
				if ( ! r || ! r.success ) {
					oprit = true;
					b.disabled = false;
					stare.className = 'ccs-stare-text ccs-stare-text--problema';
					stare.textContent = ( r && r.data && r.data.mesaj ) || 'Nu a mers.';
					return;
				}
				facute += lot.length;
				create += ( r.data && r.data.create ) || 0;
				lotulUrmator();
			} ).catch( function () {
				oprit = true;
				b.disabled = false;
				stare.className = 'ccs-stare-text ccs-stare-text--problema';
				stare.textContent = 'Nu a mers. Aduse pana acum: ' + create + '.';
			} );
		}

		lotulUrmator();
	} );

	/* Alegerea pe rand, inauntrul panoului. Starea de pornire e „ales”, deci cel mai des gest e scoaterea. */
	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-prand .ccs-alege' );
		if ( ! buton ) {
			return;
		}
		var rand = buton.closest( '.ccs-prand' );
		var panou = rand.closest( '[data-panou-produse]' );

		if ( 'nu' === buton.dataset.stare ) {
			/* „Nu importa” se tine minte: produsul nu se mai propune niciodata. */
			trimite( 'ccs_import_stare', { coduri: rand.dataset.cod, stare: 'nu' } );
			rand.classList.add( 'e-pleaca' );
			window.setTimeout( function () {
				rand.remove();
				if ( panou ) {
					impropspateazaBara( panou );
				}
			}, 240 );
			return;
		}

		/* „Import in site” e doar alegerea de acum, nu o hotarare pastrata: se scoate si se pune inapoi fara
		   sa atinga baza de date, iar ce ramane ales pleaca la apasarea butonului din bara. */
		var ales = ! rand.classList.contains( 'e-ales' );
		rand.classList.toggle( 'e-ales', ales );
		buton.classList.toggle( 'e-ales', ales );
		buton.setAttribute( 'aria-pressed', ales ? 'true' : 'false' );
		if ( panou ) {
			impropspateazaBara( panou );
		}
	} );

	/* Unde merg produsele dintr-o categorie a furnizorului. Fie alegi una care exista, fie scrii un nume si o
	   creeaza pe loc: asta e ordinea in care lucreaza omul, care se uita intai la produse. */
	document.addEventListener( 'click', function ( ev ) {
		var b = ev.target.closest( '.ccs-unde__schimba' );
		if ( ! b ) {
			return;
		}
		var f = b.closest( '.ccs-unde' ).querySelector( '.ccs-unde__formular' );
		if ( f ) {
			f.hidden = ! f.hidden;
		}
	} );

	document.addEventListener( 'click', function ( ev ) {
		var b = ev.target.closest( '.ccs-unde__salveaza' );
		if ( ! b ) {
			return;
		}
		var zona = b.closest( '.ccs-unde' );
		var stare = zona.querySelector( '.ccs-unde__stare' );
		var nume = ( zona.querySelector( '.ccs-unde__nume' ) || {} ).value || '';
		var ales = parseInt( ( zona.querySelector( '.ccs-unde__alege' ) || {} ).value || '0', 10 );

		if ( ! nume.trim() && ! ales ) {
			stare.className = 'ccs-stare-text ccs-stare-text--problema';
			stare.textContent = 'Alege o categorie sau scrie un nume.';
			return;
		}

		b.disabled = true;
		stare.className = 'ccs-stare-text';
		stare.textContent = 'Salvez...';

		/* Numele scris are intaietate: daca omul a scris ceva, aia vrea, nu ce era ales in lista. */
		var actiune = nume.trim() ? 'ccs_categorie_noua' : 'ccs_mapeaza';
		var date = nume.trim()
			? { nume: nume.trim(), cale: zona.dataset.cale, parinte: 0 }
			: { cale: zona.dataset.cale, term_id: ales };

		trimite( actiune, date ).then( function ( r ) {
			b.disabled = false;
			if ( r && r.success ) {
				window.location.reload();
				return;
			}
			stare.className = 'ccs-stare-text ccs-stare-text--problema';
			stare.textContent = ( r && r.data && r.data.mesaj ) || 'Nu a mers.';
		} ).catch( function () {
			b.disabled = false;
			stare.className = 'ccs-stare-text ccs-stare-text--problema';
			stare.textContent = 'Nu a mers.';
		} );
	} );

	/* Alegerea pe produs: „Import in site” sau „Nu importa”. A doua apasare pe acelasi buton ia hotararea
	   inapoi, fiindca o alegere fara drum de intoarcere nu e o alegere. */
	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-alege' );
		if ( ! buton ) {
			return;
		}
		var card = buton.closest( '.ccs-produs-card' );
		if ( ! card ) {
			return;
		}

		var era = buton.getAttribute( 'aria-pressed' ) === 'true';
		var stare = era ? 'sterge' : buton.dataset.stare;

		card.querySelectorAll( '.ccs-alege' ).forEach( function ( b ) {
			b.disabled = true;
		} );

		trimite( 'ccs_import_stare', { coduri: card.dataset.cod, stare: stare } ).then( function ( r ) {
			card.querySelectorAll( '.ccs-alege' ).forEach( function ( b ) {
				b.disabled = false;
				b.setAttribute( 'aria-pressed', 'false' );
				b.classList.remove( 'e-ales' );
			} );
			card.classList.remove( 'ccs-produs-card--adu', 'ccs-produs-card--nu' );

			if ( ! r || ! r.success ) {
				return;
			}
			if ( 'sterge' === stare ) {
				return;
			}
			buton.setAttribute( 'aria-pressed', 'true' );
			buton.classList.add( 'e-ales' );
			card.classList.add( 'ccs-produs-card--' + stare );

			/* „Nu importa” inseamna „nu mi-l mai propune”, deci cardul pleaca din lista. Nu pe loc: ramane o
			   clipa marcat, ca omul sa vada ce a apasat inainte sa dispara. */
			if ( 'nu' === stare ) {
				window.setTimeout( function () {
					card.classList.add( 'e-pleaca' );
					window.setTimeout( function () { card.remove(); }, 260 );
				}, 420 );
			}
		} ).catch( function () {
			card.querySelectorAll( '.ccs-alege' ).forEach( function ( b ) { b.disabled = false; } );
		} );
	} );

	/* Stergerea tokenului. Separat de salvare, si cu doua apasari: e singurul lucru din ecran care strica ceva. */
	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-token__sterge' );
		if ( ! buton ) {
			return;
		}
		var stare = document.querySelector( '.ccs-token__stare' );

		if ( 'da' !== buton.getAttribute( 'data-confirma' ) ) {
			buton.setAttribute( 'data-confirma', 'da' );
			buton.textContent = buton.dataset.confirmare;
			return;
		}

		buton.removeAttribute( 'data-confirma' );
		buton.textContent = buton.dataset.eticheta;
		buton.disabled = true;

		trimite( 'ccs_token', { sterge: 1 } ).then( function ( r ) {
			if ( r && r.success ) {
				window.location.reload();
				return;
			}
			buton.disabled = false;
			if ( stare ) {
				stare.className = 'ccs-stare-text ccs-stare-text--problema';
				stare.textContent = ( r && r.data && r.data.mesaj ) || 'Nu a mers.';
			}
		} );
	} );

	/* Salvarea tokenului. Campul nu se umple niciodata inapoi cu valoarea, nici dupa succes: ce a plecat spre
	   server ramane acolo, iar pagina nu tine un secret in DOM mai mult decat trebuie. */
	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-token__salveaza' );
		if ( ! buton ) {
			return;
		}
		var camp = document.querySelector( '.ccs-token__camp' );
		var stare = document.querySelector( '.ccs-token__stare' );
		if ( ! camp ) {
			return;
		}

		buton.disabled = true;
		if ( stare ) {
			stare.className = 'ccs-stare-text';
			stare.textContent = buton.dataset.lucrez || 'Probez...';
		}

		trimite( 'ccs_token', { token: camp.value } ).then( function ( r ) {
			camp.value = '';

			/* Starea de sus („Token configurat”, butonul de stergere, masca) se randeaza pe server. Daca am
			   schimba doar textul de langa buton, ecranul s-ar contrazice: sus ar scrie ca tokenul lipseste,
			   jos ca s-a salvat. Reincarcam, iar mesajul vine inapoi din tranzient. */
			if ( r && r.success && r.data && r.data.reincarca ) {
				window.location.reload();
				return;
			}

			buton.disabled = false;
			if ( ! stare ) {
				return;
			}
			var bun = r && r.success;
			stare.className = 'ccs-stare-text' + ( bun ? '' : ' ccs-stare-text--problema' );
			stare.textContent = bun
				? ( r.data && r.data.efect ) || 'Gata.'
				: ( r && r.data && r.data.mesaj ) || 'Nu a mers.';
		} ).catch( function () {
			buton.disabled = false;
			if ( stare ) {
				stare.className = 'ccs-stare-text ccs-stare-text--problema';
				stare.textContent = 'Nu a mers.';
			}
		} );
	} );

	/* Desfacerea unei probleme de sanatate. Textul e intreg in pagina de la inceput, doar taiat vizual: asa
	   ramane gasibil cu Ctrl+F si citibil de un cititor de ecran, fara sa cerem nimic serverului. */
	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-nota__mai' );
		if ( ! buton ) {
			return;
		}
		var nota = buton.closest( '.ccs-nota' );
		if ( ! nota ) {
			return;
		}
		var corp = nota.querySelector( '.ccs-nota__corp' );
		var deschis = nota.classList.toggle( 'ccs-nota--deschis' );
		buton.setAttribute( 'aria-expanded', deschis ? 'true' : 'false' );
		buton.textContent = deschis ? buton.dataset.deschis : buton.dataset.inchis;

		if ( ! corp ) {
			return;
		}

		var fara_animatie = '0s' === getComputedStyle( corp ).transitionDuration;

		if ( deschis ) {
			corp.style.maxHeight = corp.scrollHeight + 'px';
			if ( fara_animatie ) {
				corp.style.maxHeight = 'none';
				return;
			}
			/* Dupa ce s-a deschis scoatem plafonul: altfel un text care se reaseaza, de pilda la ingustarea
			   ferestrei, ar fi taiat la inaltimea masurata acum. */
			corp.addEventListener( 'transitionend', function laCapat( ev2 ) {
				if ( 'max-height' === ev2.propertyName ) {
					corp.style.maxHeight = 'none';
					corp.removeEventListener( 'transitionend', laCapat );
				}
			} );
			return;
		}

		/* La inchidere pornim de la inaltimea reala, nu de la `none`: dintr-o valoare automata nu se anima nimic. */
		corp.style.maxHeight = corp.scrollHeight + 'px';
		void corp.offsetHeight;
		corp.style.maxHeight = '';
	} );

	/* Readucerea ghidului. Mergem pe Panou, nu reincarcam tabul curent: cardul cu pasi se randeaza numai
	   acolo, iar un buton care pare sa nu faca nimic e mai rau decat lipsa butonului. */
	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-arata-ghid' );
		if ( ! buton ) {
			return;
		}
		ev.preventDefault();
		buton.disabled = true;
		trimite( 'ccs_arata_ghid', {} ).then( function () {
			window.location.href = buton.dataset.panou || window.location.href;
		} );
	} );

	/* Inchiderea ghidului cu pasi. */
	document.addEventListener( 'click', function ( ev ) {
		var buton = ev.target.closest( '.ccs-inchide-ghid' );
		if ( ! buton ) {
			return;
		}
		ev.preventDefault();
		buton.disabled = true;
		trimite( 'ccs_inchide_ghid', {} ).then( function () {
			var card = buton.closest( '.ccs-card' );
			if ( card ) {
				card.remove();
			}
		} );
	} );

	/* ---------------------------------------------------------------- simulatorul de preț */

	if ( ! document.getElementById( 'ccs-adaos' ) || ! sim.cost || ! sim.cost.length ) {
		return;
	}

	/**
	 * Semnătura panoului, aceeași ca `ccs_ui_delta()` din PHP: o valoare care se schimbă, scrisă „acum → nou”.
	 *
	 * @param {number} acum Valoarea de acum.
	 * @param {number} nou  Valoarea propusă.
	 * @return {string} HTML.
	 */
	function delta( acum, nou ) {
		var dir = nou > acum ? 'sus' : ( nou < acum ? 'jos' : '' );
		var cat = acum > 0 && dir
			? '<span class="ccs-delta__cat">' + ( 'sus' === dir ? '+' : '−' ) +
				lei( Math.abs( nou / acum - 1 ) * 100, 0 ) + '%</span>'
			: '';
		return '<span class="ccs-delta' + ( dir ? ' ccs-delta--' + dir : '' ) +
			'"><span class="ccs-delta__acum">' + lei( acum ) +
			'</span><span class="ccs-delta__sageata" aria-hidden="true">→</span>' +
			'<span class="ccs-delta__nou">' + lei( nou ) + '</span>' + cat + '</span>';
	}

	/** Aceeași regulă ca `ccs_pret()` din PHP. */
	function pretPropus( cost, taxa, p ) {
		var c = cost * p.cota + ( p.include_taxa_eco ? taxa : 0 );
		if ( c <= 0 ) {
			return 0;
		}
		var rezultat = Math.max( c * p.adaos, c + p.marja, p.pret_minim );
		return 'sus' === p.rotunjire ? Math.ceil( rezultat ) : Math.round( rezultat * 100 ) / 100;
	}

	/** Șase produse, de la cel mai ieftin la cel mai scump, alese o singură dată. */
	var exemple = ( function () {
		var indici = sim.cost.map( function ( _, i ) {
			return i;
		} );
		indici.sort( function ( a, b ) {
			return sim.cost[ a ] - sim.cost[ b ];
		} );
		return [ 0, 0.25, 0.5, 0.75, 0.95, 0.999 ].map( function ( f ) {
			return indici[ Math.min( indici.length - 1, Math.round( f * ( indici.length - 1 ) ) ) ];
		} );
	} )();

	function politicaDinPagina() {
		return {
			adaos: parseFloat( document.getElementById( 'ccs-adaos' ).value ),
			cota: parseFloat( document.getElementById( 'ccs-cota' ).value ),
			marja: parseFloat( document.getElementById( 'ccs-marja' ).value ),
			pret_minim: date.politica ? date.politica.pret_minim_lei : 0,
			rotunjire: document.getElementById( 'ccs-rotunjire' ).value,
			include_taxa_eco: date.politica ? date.politica.include_taxa_eco : true
		};
	}

	function deseneaza() {
		var p = politicaDinPagina();
		var sus = 0, jos = 0, egal = 0, subCost = 0;
		var deltaSus = 0, deltaJos = 0;
		var i;

		for ( i = 0; i < sim.cost.length; i++ ) {
			var costCuTva = sim.cost[ i ] * p.cota + ( p.include_taxa_eco ? sim.taxa[ i ] : 0 );
			var nou = pretPropus( sim.cost[ i ], sim.taxa[ i ], p );
			var acum = sim.pret[ i ];

			if ( nou - costCuTva < 0 ) {
				subCost++;
			}

			var d = nou - acum;
			if ( d > 0.009 ) {
				sus++;
				deltaSus += d;
			} else if ( d < -0.009 ) {
				jos++;
				deltaJos += -d;
			} else {
				egal++;
			}
		}

		document.getElementById( 'ccs-adaos-val' ).textContent = '+' + Math.round( ( p.adaos - 1 ) * 100 ) + '%';
		document.getElementById( 'ccs-marja-val' ).textContent = lei( p.marja ) + ' lei';

		document.getElementById( 'ccs-e-sus' ).textContent =
			nr( sus ) + ( sus ? '  (în medie +' + lei( deltaSus / sus ) + ' lei)' : '' );
		document.getElementById( 'ccs-e-jos' ).textContent =
			nr( jos ) + ( jos ? '  (în medie −' + lei( deltaJos / jos ) + ' lei)' : '' );
		document.getElementById( 'ccs-e-egal' ).textContent = nr( egal );
		document.getElementById( 'ccs-e-subcost' ).textContent = nr( subCost );


		document.getElementById( 'ccs-exemple' ).innerHTML = exemple.map( function ( i ) {
			var costCuTva = sim.cost[ i ] * p.cota + ( p.include_taxa_eco ? sim.taxa[ i ] : 0 );
			var nou = pretPropus( sim.cost[ i ], sim.taxa[ i ], p );
			var castig = nou - costCuTva;
			return '<tr><td class="num">' + lei( sim.cost[ i ] ) + '</td><td class="num">' +
				delta( sim.pret[ i ], nou ) + '</td><td class="num' +
				( castig < 0 ? ' ccs-rosu' : '' ) + '">' + lei( castig ) + '</td></tr>';
		} ).join( '' );
	}

	[ 'ccs-adaos', 'ccs-cota', 'ccs-marja', 'ccs-rotunjire' ].forEach( function ( id ) {
		var el = document.getElementById( id );
		el.addEventListener( 'input', deseneaza );
		el.addEventListener( 'change', deseneaza );
	} );
	deseneaza();

	var salveaza = document.getElementById( 'ccs-salveaza-politica' );
	if ( salveaza ) {
		salveaza.addEventListener( 'click', function ( ev ) {
			ev.preventDefault();
			var stare = document.getElementById( 'ccs-politica-stare' );
			var p = politicaDinPagina();
			salveaza.disabled = true;
			arataStare( stare, texte.lucrez, false );

			trimite( 'ccs_politica', {
				adaos: p.adaos,
				cota_tva: p.cota,
				marja_minima_lei: p.marja,
				rotunjire: p.rotunjire
			} ).then( function ( raspuns ) {
				salveaza.disabled = false;
				if ( ! raspuns || ! raspuns.success ) {
					arataStare( stare, ( raspuns && raspuns.data && raspuns.data.mesaj ) || texte.eroare, true );
					return;
				}
				var e = raspuns.data.efect;
				arataStare(
					stare,
					'Salvat. Verificat pe server: ' + nr( e.sus ) + ' prețuri în sus, ' + nr( e.jos ) +
						' în jos, câștig brut ' + ( e.marja_delta >= 0 ? '+' : '−' ) +
						lei( Math.abs( e.marja_delta ), 1 ) + '%.',
					false
				);
			} ).catch( function () {
				salveaza.disabled = false;
				arataStare( stare, texte.eroare, true );
			} );
		} );
	}
}() );
