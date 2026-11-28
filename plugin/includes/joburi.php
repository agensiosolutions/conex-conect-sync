<?php
/**
 * Joburile programate.
 *
 * Folosim Action Scheduler, care vine cu WooCommerce, nu `wp_cron` direct: ține coada în baza de date, reia ce a
 * eșuat, nu pierde joburi când două cereri pică în același moment și are un ecran propriu de urmărit. Pe un magazin
 * fără trafic noaptea, `wp_cron` pur și simplu nu rulează, pentru că depinde de vizitatori.
 *
 * Ce se întâmplă la fiecare rulare de catalog: se preia catalogul în tabelele noastre, se reface potrivirea dacă
 * s-au adăugat produse, și, dacă modul raport e oprit, se aplică în WooCommerce ce s-a schimbat. Cu modul raport
 * pornit, jobul nu atinge magazinul deloc: doar ține copia locală la zi, ca panoul să arate cifre proaspete.
 *
 * Fereastra de noapte (19:00-05:00) e pentru endpoint-urile grele ale furnizorului. Deocamdată niciun job nu intră
 * acolo; `ccs_joburi_definitii()` e locul unde se adaugă, la etapa 4, odată cu imaginile.
 *
 * @package conex-conect-sync
 */

defined( 'ABSPATH' ) || exit;

const CCS_GRUP_JOBURI = 'conex-conect-sync';
const CCS_LACAT       = 'ccs_job_in_lucru';

/**
 * Joburile pe care le cunoaște pluginul.
 *
 * @return array hook => array( nume, interval în secunde, doar_noaptea ).
 */
function ccs_joburi_definitii() {
	$setari = ccs_setari();

	$joburi = array(
		'ccs_job_catalog' => array(
			'nume'         => __( 'Catalogul furnizorului', 'conex-conect-sync' ),
			'interval'     => max( 5, (int) $setari['interval_catalog'] ) * MINUTE_IN_SECONDS,
			'doar_noaptea' => false,
		),
	);

	/**
	 * Permite adăugarea de joburi programate.
	 *
	 * @param array $joburi Joburile.
	 */
	$joburi = apply_filters( 'ccs_joburi', $joburi );

	// Joburile de noapte se leagă de ora de perete, nu de un interval. Vezi `ccs_joburi_porneste()`.
	foreach ( $joburi as $hook => $job ) {
		if ( ! isset( $job['ora'] ) && ! empty( $job['doar_noaptea'] ) ) {
			$joburi[ $hook ]['ora'] = CCS_NOAPTE_DE_LA;
		}
	}

	return $joburi;
}

/**
 * Amprenta programării unui job, ca să se vadă când s-a schimbat.
 *
 * Fără ea, `ccs_joburi_porneste()` n-ar ști că un job programat pe interval trebuie trecut pe oră fixă: ar
 * vedea că există deja o acțiune și ar pleca mai departe.
 *
 * @param array $job Definiția.
 * @return string
 */
function ccs_job_amprenta( $job ) {
	return isset( $job['ora'] )
		? sprintf( 'zilnic:%02d:%02d', (int) $job['ora'], isset( $job['minut'] ) ? (int) $job['minut'] : 0 )
		: 'interval:' . (int) $job['interval'];
}

/**
 * Orarul unui job, scris pentru om.
 *
 * @param array $job Definiția.
 * @return string
 */
function ccs_job_orar( $job ) {
	if ( ! isset( $job['ora'] ) ) {
		return sprintf(
			/* translators: %d: câte minute. */
			__( 'la fiecare %d minute', 'conex-conect-sync' ),
			(int) $job['interval'] / MINUTE_IN_SECONDS
		);
	}

	return sprintf(
		/* translators: %s: ora, în forma HH:MM. */
		__( 'zilnic la %s', 'conex-conect-sync' ),
		sprintf( '%02d:%02d', (int) $job['ora'], isset( $job['minut'] ) ? (int) $job['minut'] : 0 )
	);
}

/**
 * Programează joburile, sau le reprogramează dacă s-a schimbat intervalul.
 *
 * @return void
 */
function ccs_joburi_porneste() {
	if ( ! function_exists( 'as_schedule_recurring_action' ) ) {
		ccs_jurnal( 'eroare', 'Action Scheduler lipsește. Vine cu WooCommerce; fără el nu se pot programa joburi.' );
		return;
	}

	$amprente = (array) get_option( 'ccs_joburi_amprente', array() );

	foreach ( ccs_joburi_definitii() as $hook => $job ) {
		$amprenta   = ccs_job_amprenta( $job );
		$urmatoarea = as_next_scheduled_action( $hook, null, CCS_GRUP_JOBURI );

		if ( $urmatoarea && ( $amprente[ $hook ] ?? '' ) === $amprenta ) {
			continue;
		}
		if ( $urmatoarea ) {
			as_unschedule_all_actions( $hook, null, CCS_GRUP_JOBURI );
		}

		if ( isset( $job['ora'] ) ) {
			ccs_job_programeaza_zilnic( $hook, $job );
		} else {
			as_schedule_recurring_action( time() + $job['interval'], $job['interval'], $hook, array(), CCS_GRUP_JOBURI );
		}

		$amprente[ $hook ] = $amprenta;
		ccs_jurnal( 'info', sprintf( 'Job programat: %s, %s.', $hook, ccs_job_orar( $job ) ) );
	}

	update_option( 'ccs_joburi_amprente', $amprente, false );
}

/**
 * Programează o rulare zilnică, la următoarea oră potrivită.
 *
 * O acțiune unică, nu una repetitivă, și se reprogramează după fiecare rulare. Pare mai multă muncă decât
 * `as_schedule_recurring_action()`, dar celelalte două variante sunt amândouă greșite:
 *
 *   - **repetitiv pe interval** pune următoarea rulare la 24 de ore *după terminare*, deci fiecare întârziere
 *     se adună. Măsurat pe 28 noiembrie: rezumatul pe email, programat la 13:07, rulase cu două ore
 *     întârziere și se reprogramase singur la 15:22 a doua zi. Pe joburile legate de fereastra de noapte a
 *     furnizorului, 19:00-05:00, în câteva săptămâni ar ieși din ea și n-ar mai merge deloc;
 *   - **expresie cron** se evaluează în UTC, nu în fusul site-ului. `10 19 * * *` a ajuns programat la 21:10
 *     ora României. Aș fi putut scrie ora în UTC, dar atunci s-ar muta cu o oră la fiecare schimbare de oră
 *     de vară, de două ori pe an, în tăcere.
 *
 * Recalculând ora locală la fiecare reprogramare, ora rămâne aceeași și vara, și iarna.
 *
 * @param string $hook Hook-ul.
 * @param array  $job  Definiția, cu `ora` și opțional `minut`.
 * @return void
 */
function ccs_job_programeaza_zilnic( $hook, $job ) {
	if ( ! function_exists( 'as_schedule_single_action' ) ) {
		return;
	}
	$cand = ccs_joburi_urmatoarea_ora( (int) $job['ora'], isset( $job['minut'] ) ? (int) $job['minut'] : 0 );

	// O margine de un minut. Reprogramarea se face chiar după ce jobul a rulat, iar dacă Action Scheduler l-a
	// pornit cu câteva secunde mai devreme de minutul țintă, ora de azi e încă în viitor: s-ar reprograma la
	// câteva secunde distanță și ar rula de două ori în aceeași seară.
	if ( $cand < time() + MINUTE_IN_SECONDS ) {
		$cand += DAY_IN_SECONDS;
	}

	as_schedule_single_action( $cand, $hook, array(), CCS_GRUP_JOBURI );
}

/**
 * După ce un job zilnic s-a încheiat, îl pune la loc în coadă.
 *
 * Legat de `action_scheduler_completed_action`, nu de `action_scheduler_after_execute`. Diferența n-are nimic
 * teoretic: în `ActionScheduler_Abstract_QueueRunner::process_action()`, `after_execute` se declanșează pe
 * linia 104, iar `mark_complete()` abia pe 105. Chemată de acolo, verificarea „mai e ceva în coadă?” găsea
 * chiar acțiunea care tocmai rulase și ieșea fără să reprogrameze nimic. Pe 28 noiembrie cele trei joburi de
 * noapte au rulat la secundă și n-au mai revenit niciodată.
 *
 * Legat și de eșecuri: un job care a căzut trebuie să se întoarcă mâine, nu să dispară. Plasa de pe
 * `admin_init` rămâne pentru cazul în care nici cârligele astea nu se declanșează.
 *
 * Într-un singur loc, nu în cele patru handlere: patru locuri de unde se poate uita.
 *
 * @param int $action_id Id-ul acțiunii încheiate.
 * @return void
 */
function ccs_joburi_dupa_rulare( $action_id ) {
	if ( ! class_exists( 'ActionScheduler' ) || ! function_exists( 'as_next_scheduled_action' ) ) {
		return;
	}

	$actiune = ActionScheduler::store()->fetch_action( (int) $action_id );
	if ( ! $actiune || ! method_exists( $actiune, 'get_hook' ) ) {
		return;
	}
	$hook = $actiune->get_hook();

	$joburi = ccs_joburi_definitii();
	if ( ! isset( $joburi[ $hook ]['ora'] ) || ! ccs_setari()['joburi_pornite'] ) {
		return;
	}
	if ( as_next_scheduled_action( $hook, null, CCS_GRUP_JOBURI ) ) {
		return;
	}

	ccs_job_programeaza_zilnic( $hook, $joburi[ $hook ] );
}
add_action( 'action_scheduler_completed_action', 'ccs_joburi_dupa_rulare' );
add_action( 'action_scheduler_failed_execution', 'ccs_joburi_dupa_rulare' );
add_action( 'action_scheduler_failed_action', 'ccs_joburi_dupa_rulare' );

/**
 * Oprește toate joburile.
 *
 * @return void
 */
function ccs_joburi_opreste() {
	if ( ! function_exists( 'as_unschedule_all_actions' ) ) {
		return;
	}
	foreach ( array_keys( ccs_joburi_definitii() ) as $hook ) {
		as_unschedule_all_actions( $hook, null, CCS_GRUP_JOBURI );
	}
	ccs_jurnal( 'info', 'Joburile au fost oprite.' );
}

/**
 * Intervalul cu care e programat un job acum.
 *
 * Action Scheduler nu are o funcție pentru asta, deci îl citim din acțiunea programată.
 *
 * @param string $hook Hook-ul.
 * @return int Intervalul în secunde, sau 0.
 */
function ccs_job_interval_programat( $hook ) {
	if ( ! class_exists( 'ActionScheduler' ) ) {
		return 0;
	}
	$ids = as_get_scheduled_actions(
		array(
			'hook'     => $hook,
			'group'    => CCS_GRUP_JOBURI,
			'status'   => ActionScheduler_Store::STATUS_PENDING,
			'per_page' => 1,
		),
		'ids'
	);
	if ( ! $ids ) {
		return 0;
	}
	$actiune  = ActionScheduler::store()->fetch_action( reset( $ids ) );
	$programa = $actiune ? $actiune->get_schedule() : null;

	return $programa && method_exists( $programa, 'get_recurrence' ) ? (int) $programa->get_recurrence() : 0;
}

/**
 * Următorul moment din fereastra de noapte a furnizorului, devreme în ea.
 *
 * Devreme, pentru că rata de eșec a API-ului crește pe parcursul nopții: la 19:04 totul mergea din prima, la 21:52
 * un endpoint a dat 500 de cinci ori la rând.
 *
 * @return int Timestamp.
 */
function ccs_joburi_urmatoarea_noapte( $minut = 10 ) {
	return ccs_joburi_urmatoarea_ora( CCS_NOAPTE_DE_LA, $minut );
}

/**
 * Următoarea oră și minut din zi, ca timestamp.
 *
 * Ora se socotește în fusul furnizorului și se întoarce ca timestamp real, cum vrea Action Scheduler.
 * Amestecul dintre `current_time('timestamp')` și `strtotime()` dă o oră deplasată cu offsetul fusului: pe un
 * site pe Europe/Bucharest, un job gândit pentru 19:10 ajunge programat la 21:10.
 *
 * @param int $ora   Ora, 0-23.
 * @param int $minut Minutul, 0-59.
 * @return int Timestamp.
 */
function ccs_joburi_urmatoarea_ora( $ora, $minut = 0 ) {
	$acum = ccs_api_ora_furnizor();
	if ( ! $acum ) {
		return time() + HOUR_IN_SECONDS;
	}

	$tinta = $acum->setTime( max( 0, min( 23, (int) $ora ) ), max( 0, min( 59, (int) $minut ) ), 0 );
	if ( $tinta <= $acum ) {
		$tinta = $tinta->modify( '+1 day' );
	}
	return $tinta->getTimestamp();
}

/**
 * Adâncimea la care suntem în lacăt, în procesul ăsta.
 *
 * Lacătul trebuie să fie reintrant: jobul de catalog îl ia pentru toată rularea, iar înăuntru cheamă
 * `ccs_aplica()`, care și-l cere și ea. Fără un contor, fie a doua cerere ar refuza rularea propriului job, fie
 * prima eliberare ar debloca în mijlocul lucrului.
 *
 * @param int $delta +1 la luare, -1 la eliberare, 0 ca să întrebi.
 * @return int Adâncimea de după.
 */
function ccs_lacat_adancime( $delta = 0 ) {
	static $n = 0;
	$n = max( 0, $n + (int) $delta );
	return $n;
}

/**
 * Ia lacătul de scriere.
 *
 * Până acum lacătul era luat doar de jobul de catalog, deci o rulare manuală din linia de comandă sau un import
 * pornit din panou treceau pe lângă el și puteau să scrie peste jobul de noapte. Acum îl iau toate operațiile
 * care schimbă produse.
 *
 * Expiră singur, ca o rulare căzută să nu blocheze magazinul până vine cineva. O jumătate de oră e peste cea mai
 * lungă operație măsurată (aplicarea pe 3.900 de produse ia în jur de șase minute).
 *
 * @param string $ce Ce se face, ca mesajul celui respins să spună de ce.
 * @return true|WP_Error
 */
function ccs_lacat_ia( $ce ) {
	if ( ccs_lacat_adancime() > 0 ) {
		ccs_lacat_adancime( 1 );
		return true;
	}

	$acum = get_transient( CCS_LACAT );
	if ( $acum ) {
		return new WP_Error(
			'ccs_ocupat',
			sprintf(
				/* translators: %s: ce rulează deja. */
				__( 'Rulează deja altceva: %s. Încearcă după ce se termină.', 'conex-conect-sync' ),
				is_array( $acum ) ? (string) ( $acum['ce'] ?? '' ) : (string) $acum
			)
		);
	}

	set_transient( CCS_LACAT, array( 'ce' => (string) $ce, 'de_la' => time() ), 30 * MINUTE_IN_SECONDS );
	ccs_lacat_adancime( 1 );
	return true;
}

/**
 * Lasă lacătul.
 *
 * Se cheamă din `finally`, ca o excepție să nu lase magazinul blocat.
 *
 * @return void
 */
function ccs_lacat_lasa() {
	if ( 0 === ccs_lacat_adancime( -1 ) ) {
		delete_transient( CCS_LACAT );
	}
}

/**
 * Rulează ceva ținând lacătul, și îl lasă orice s-ar întâmpla.
 *
 * `finally`, nu o eliberare la final: o excepție în mijlocul unei aplicări ar lăsa altfel magazinul blocat o
 * jumătate de oră.
 *
 * @param string   $ce    Ce se face.
 * @param callable $munca Munca propriu-zisă.
 * @return mixed Ce întoarce `$munca`, sau WP_Error dacă lacătul e luat.
 */
function ccs_cu_lacat( $ce, $munca ) {
	$lacat = ccs_lacat_ia( $ce );
	if ( is_wp_error( $lacat ) ) {
		return $lacat;
	}
	try {
		return $munca();
	} finally {
		ccs_lacat_lasa();
	}
}

/**
 * Jobul de catalog.
 *
 * @return void
 */
function ccs_job_catalog() {
	$lacat = ccs_lacat_ia( __( 'preluarea catalogului', 'conex-conect-sync' ) );
	if ( is_wp_error( $lacat ) ) {
		ccs_jurnal( 'avertisment', 'O rulare e deja în lucru. O sar pe asta.' );
		return;
	}

	try {
		$catalog = ccs_catalog_preia();
		if ( is_wp_error( $catalog ) ) {
			ccs_jurnal( 'eroare', 'Preluarea catalogului a eșuat: ' . $catalog->get_error_message() );
			// Scrisă, nu doar jurnalizată: verificarea de sănătate trebuie să poată spune ce fel de problemă e,
			// iar un token respins și un catalog înjumătățit cer de la om lucruri complet diferite.
			ccs_eroare_retine( $catalog );
			return;
		}
		ccs_eroare_uita();

		// Potrivirea se reface doar dacă s-au adăugat produse noi la furnizor; altfel legăturile sunt aceleași.
		if ( $catalog['noi'] > 0 ) {
			$potrivire = ccs_potriveste( true );
			ccs_jurnal( 'info', sprintf( '%d produse noi la furnizor, %d produse legate după repotrivire.', $catalog['noi'], $potrivire['legate'] ) );
		}

		// Panoul trebuie să arate cifrele de acum, nu pe cele dinainte de rulare.
		if ( function_exists( 'ccs_admin_uita' ) ) {
			ccs_admin_uita();
		}

		$setari = ccs_setari();
		if ( $setari['mod_raport'] ) {
			ccs_jurnal( 'info', 'Modul raport e pornit, deci nu scriu nimic în WooCommerce.' );
			return;
		}

		$aplicare = ccs_aplica();
		if ( is_wp_error( $aplicare ) ) {
			// Pragul de schimbări care sare într-un job nesupravegheat e exact ce trebuie să se întâmple: ceva s-a
			// schimbat mult mai mult decât de obicei și cineva trebuie să se uite.
			ccs_jurnal( 'avertisment', 'Nu am aplicat: ' . $aplicare->get_error_message() );
			return;
		}

		ccs_jurnal(
			'info',
			sprintf( 'Aplicat: %d produse, %d prețuri, %d stocuri.', $aplicare['atinse'], $aplicare['pret'], $aplicare['stoc'] )
		);
	} finally {
		ccs_lacat_lasa();
	}
}
add_action( 'ccs_job_catalog', 'ccs_job_catalog' );

/**
 * Starea joburilor, pentru panou și pentru linia de comandă.
 *
 * @return array hook => array( 'nume', 'pornit', 'urmatoarea', 'interval' ), pe chei, nu pe poziții.
 */
function ccs_joburi_stare() {
	$stare = array();
	foreach ( ccs_joburi_definitii() as $hook => $job ) {
		$urmatoarea     = function_exists( 'as_next_scheduled_action' ) ? as_next_scheduled_action( $hook, null, CCS_GRUP_JOBURI ) : false;
		$stare[ $hook ] = array(
			'nume'       => $job['nume'],
			'pornit'     => (bool) $urmatoarea,
			'urmatoarea' => is_int( $urmatoarea ) ? $urmatoarea : 0,
			'interval'   => $job['interval'],
			'orar'       => ccs_job_orar( $job ),
		);
	}
	return $stare;
}

/**
 * Repune joburile în coadă dacă setarea spune că trebuie să ruleze, dar coada e goală.
 *
 * Programarea se făcea doar la schimbarea setării. Asta lasă o gaură: dacă setarea e deja pornită și acțiunile
 * dispar din alt motiv, nimic nu le mai aduce înapoi, iar panoul arată „rularea automată pornită” în timp ce nu
 * rulează nimic. Se întâmplă după orice dezactivare și reactivare a pluginului, fiindcă dezactivarea golește
 * coada iar reactivarea nu o reface. Exact tiparul care a ținut feed-ul vechi oprit nouă luni: un sistem care
 * spune că merge și nu merge.
 *
 * Verificarea costă un singur `as_next_scheduled_action()` pe oră, păzită de un transient.
 *
 * @return void
 */
function ccs_joburi_verifica() {
	if ( ! ccs_setari()['joburi_pornite'] || ! function_exists( 'as_next_scheduled_action' ) ) {
		return;
	}
	if ( get_transient( 'ccs_joburi_verificate' ) ) {
		return;
	}
	set_transient( 'ccs_joburi_verificate', 1, HOUR_IN_SECONDS );

	// Toate joburile, nu doar catalogul. Cele zilnice se reprogramează singure după fiecare rulare, dar dacă o
	// rulare cade, nu se mai reprogramează nimeni: aici e singura plasă.
	$lipsa = array();
	foreach ( array_keys( ccs_joburi_definitii() ) as $hook ) {
		if ( ! as_next_scheduled_action( $hook, null, CCS_GRUP_JOBURI ) ) {
			$lipsa[] = $hook;
		}
	}
	if ( ! $lipsa ) {
		return;
	}

	ccs_jurnal(
		'avertisment',
		sprintf( 'Rularea automată era pornită, dar lipseau din coadă: %s. Le-am repus.', implode( ', ', $lipsa ) )
	);
	ccs_joburi_porneste();
}
add_action( 'admin_init', 'ccs_joburi_verifica' );

/**
 * Pornește sau oprește joburile când se schimbă setarea.
 *
 * @param mixed $vechi Setările de dinainte.
 * @param mixed $nou   Setările de acum.
 * @return void
 */
function ccs_joburi_la_setari( $vechi, $nou ) {
	$pornite_acum = ! empty( $nou['joburi_pornite'] );
	$interval_nou = isset( $nou['interval_catalog'] ) ? (int) $nou['interval_catalog'] : 0;
	$interval_vechi = isset( $vechi['interval_catalog'] ) ? (int) $vechi['interval_catalog'] : 0;

	if ( ! $pornite_acum ) {
		ccs_joburi_opreste();
		return;
	}
	if ( empty( $vechi['joburi_pornite'] ) || $interval_nou !== $interval_vechi ) {
		ccs_joburi_porneste();
	}
}
add_action( 'update_option_' . CCS_OPTIUNE_SETARI, 'ccs_joburi_la_setari', 10, 2 );

/**
 * La dezactivarea pluginului, joburile nu rămân în coadă.
 *
 * @return void
 */
function ccs_joburi_la_dezactivare() {
	ccs_joburi_opreste();
}
register_deactivation_hook( CCS_FISIER, 'ccs_joburi_la_dezactivare' );
