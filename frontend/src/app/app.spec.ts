import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { Camara } from './components/camara/camara';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render the Vigía Hogar brand', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.marca strong')?.textContent).toContain('vigíahogar');
  });
});

describe('Monitoreo entre pantallas', () => {
  it('sigue analizando con la misma cámara tras navegar y permite detenerla fuera de su vista', async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations()
      ]
    }).compileComponents();
    spyOn(App.prototype, 'ngOnInit').and.stub();
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    await router.navigateByUrl('/camara');
    fixture.detectChanges();

    const camara: Camara = fixture.debugElement.query(By.directive(Camara)).componentInstance;
    const video = camara.video.nativeElement;
    const flujo = new MediaStream();
    spyOn(navigator.mediaDevices, 'getUserMedia').and.resolveTo(flujo);
    spyOn(video, 'play').and.resolveTo();
    spyOn(camara, 'habilitarAudio' as never);
    spyOnProperty(video, 'videoWidth').and.returnValue(640);
    spyOnProperty(video, 'videoHeight').and.returnValue(480);
    const canvas = camara.canvas.nativeElement;
    spyOn(canvas.getContext('2d')!, 'drawImage');
    spyOn(canvas, 'toBlob').and.callFake((callback) => callback(new Blob()));
    await camara.iniciarCamara();

    await router.navigateByUrl('/imagen');
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(Camara)).componentInstance).toBe(camara);
    expect(video.srcObject).toBe(flujo);
    expect(video.isConnected).toBeTrue();
    expect(camara.activo).toBeTrue();

    camara['enviarFotograma']();
    http.expectOne((req) => req.url.endsWith('/detectar_camara')).flush({
      imagen: 'AA==', objetos: [], total: 0
    });
    expect(camara.imagenResultado).toBe('data:image/jpeg;base64,AA==');
    expect(fixture.nativeElement.querySelector('.monitoreo-en-segundo-plano').textContent)
      .toContain('Cámara monitoreando');
    const silencio: HTMLButtonElement = fixture.nativeElement.querySelector(
      '.monitoreo-en-segundo-plano button[aria-pressed]'
    );
    silencio.click();
    fixture.detectChanges();
    expect(silencio.getAttribute('aria-pressed')).toBe('true');

    await router.navigateByUrl('/camara');
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(Camara)).componentInstance).toBe(camara);
    expect(video.srcObject).toBe(flujo);
    expect(camara.sonidoSilenciado).toBeTrue();

    await router.navigateByUrl('/imagen');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.monitoreo-en-segundo-plano button').click();
    fixture.detectChanges();
    expect(camara.activo).toBeFalse();
    expect(video.srcObject).toBeNull();
    expect(fixture.nativeElement.querySelector('.monitoreo-en-segundo-plano')).toBeNull();
    http.verify();
  });
});
